//! The inputs of the sixth round: profiles of data without noise, and as many parameters as rows (or more). The expected values are
//! worked out by hand, in the comment beside them.
use curve_fit::*;

fn near(a: f64, b: f64, tol: f64) {
    assert!((a - b).abs() <= tol * b.abs() || a == b, "{a:?} is not {b:?}");
}
/// Numbers in 0..1 that are the same in every run (a linear congruential generator modulo 2^64).
struct Dice(u64);
impl Dice {
    fn next(&mut self) -> f64 {
        self.0 = self.0.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
        (self.0 >> 11) as f64 / (1u64 << 53) as f64
    }
    fn within(&mut self, a: f64, b: f64) -> f64 {
        a + (b - a) * self.next()
    }
}
fn poly<'a>(p: usize) -> PointModel<'a> {
    PointModel::new(move |x, b| b.iter().rev().fold(0.0, |s, b| s * x[0] + b)).with_grad_b(move |x, _, g| (0..p).for_each(|k| g[k] = x[0].powi(k as i32)))
}

/// A limit of a parameter that the data give to rounding errors: `Edge` or `Crossing`, near the estimate `b`.
fn tight(l: &Limit, b: f64, tol: f64) -> bool {
    matches!(l.kind, LimitKind::Edge | LimitKind::Crossing) && (l.value - b).abs() <= tol * b.abs()
}

#[test]
fn a_profile_of_a_line_without_noise() {
    // the slope is known to 16 digits: no limit can be far from it
    let line = PointModel::new(|x, b| b[0] + b[1] * x[0]);
    let x: Vec<f64> = (0..10).map(|i| i as f64 / 10.0).collect();
    for slope in [70.0, 7e4, 1e6, 7.0, 12345.678, 3e5] {
        let y: Vec<f64> = x.iter().map(|x| 0.1 + slope * x).collect();
        let pr = Problem::new(&line, Data { x: &x, k: 1, y: &y, sy: None });
        let f = pr.fit(&[1.0, 1.0]).unwrap();
        assert_eq!(f.status, Status::Converged);
        near(f.params[1], slope, 1e-14);
        for points in [0, 2] {
            let p = pr.profile(&f, 1, 0.95, points).unwrap();
            assert!(tight(&p.lower, slope, 1e-13) && tight(&p.upper, slope, 1e-13), "{slope}: {p:?}");
            assert!(p.lower.value <= f.params[1] && f.params[1] <= p.upper.value);
            assert_eq!(p.points.len(), 1 + 2 * points);
        }
    }
}

#[test]
fn a_profile_narrower_than_the_doubles() {
    // four times the same y with small absolute errors: the limits are y -+ 1.96 sy/2, and no double but y lies between them.
    // The constrained sum at the next double is far above the critical value, so the profile ends at y itself
    let constant = PointModel::new(|_, b| b[0]);
    for (y, sy) in [(299792458.0, 1e-9), (1e6, 1e-11), (-1e6, 1e-11)] {
        let (y, sy) = ([y; 4], [sy; 4]);
        let mut pr = Problem::new(&constant, Data { x: &[0.0; 4], k: 1, y: &y, sy: Some(&sy) });
        pr.options.errors = Errors::Absolute;
        let f = pr.fit(&[1.0]).unwrap();
        let p = pr.profile(&f, 0, 0.95, 0).unwrap();
        let want = Limit { value: y[0], kind: LimitKind::Edge };
        assert_eq!((f.params[0], p.lower, p.upper), (y[0], want, want));
        // a bound at the estimate, or at the next double, comes first
        for wall in [y[0], y[0].next_up()] {
            pr.options.bounds = Some(vec![(f64::NEG_INFINITY, wall)]);
            let kind = pr.profile(&f, 0, 0.95, 0).unwrap().upper.kind;
            assert_eq!(kind, if wall == y[0] { LimitKind::Bound } else { LimitKind::Edge });
        }
    }
}

#[test]
fn no_open_limit_without_noise() {
    // 300 lines and 300 decays: every parameter is determined, so no limit is infinite
    let line = PointModel::new(|x, b| b[0] + b[1] * x[0]);
    let decay = PointModel::new(|x, b| b[0] * (-b[1] * x[0]).exp() + b[2]);
    let mut dice = Dice(6);
    let (mut limits, mut open) = (0, 0);
    for m in 0..600 {
        let truth: Vec<f64> = if m < 300 {
            (0..2).map(|_| 10f64.powf(dice.within(-3.0, 6.0))).collect()
        } else {
            vec![dice.within(1.0, 100.0), dice.within(0.3, 2.0), dice.within(-10.0, 10.0)]
        };
        let model = if m < 300 { &line } else { &decay };
        let x: Vec<f64> = (0..10).map(|i| i as f64 * if m < 300 { 0.1 } else { 0.4 }).collect();
        let mut y = vec![0.0; 10];
        model.eval(Rows::new(&x, 10, 1).unwrap(), &truth, &mut y).unwrap();
        let pr = Problem::new(model, Data { x: &x, k: 1, y: &y, sy: None });
        let start: Vec<f64> = if m < 300 { vec![1.0, 1.0] } else { truth.iter().map(|t| 1.2 * t).collect() };
        let f = pr.fit(&start).unwrap();
        for k in 0..truth.len() {
            let Ok(p) = pr.profile(&f, k, 0.95, 0) else { continue }; // without any residual there are no errors, and no profile
            limits += 2;
            open += usize::from(p.lower.kind == LimitKind::Open) + usize::from(p.upper.kind == LimitKind::Open);
            assert!(p.lower.value <= f.params[k] && f.params[k] <= p.upper.value);
        }
    }
    println!("{open} of {limits} limits are open");
    assert!(limits > 1000);
    assert_eq!(open, 0);
}

#[test]
fn as_many_parameters_as_rows() {
    // polynomials through all points, by divided differences where the numbers are given
    let (q3, q4) = (poly(3), poly(4));
    let all = |p: usize| (0..p).collect::<Vec<_>>();
    // 0.835, -10.95, 6.375: 2.2 and 1.2 apart from each other the slopes are -0.75 and 12, and (12 + 0.75)/2 = 6.375
    let mut pr = Problem::new(&q3, Data { x: &[0.2, 1.4, 2.2], k: 1, y: &[-1.1, -2.0, 7.6], sy: None });
    for linear in [vec![], all(3), vec![0, 2]] {
        pr.options.linear = linear;
        let f = pr.fit(&[1.0; 3]).unwrap();
        assert_eq!((f.status, f.rank, f.dof, f.certificate.at_rounding_level), (Status::Interpolates, 3, 0, true), "{:?} {f:?}", pr.options.linear);
        assert!(f.std_errors.is_none() && f.s.is_none() && f.rss < 1e-27);
        for (b, want) in f.params.iter().zip([0.835, -10.95, 6.375]) {
            near(*b, want, 1e-12);
        }
    }
    for (x, y) in [(&[0.0, 1.3, 2.2][..], &[-0.7, -8.3, 7.5][..]), (&[0.0, 1.6, 2.3, 3.7], &[-6.0, 8.0, -5.2, 1.0])] {
        let mut pr = Problem::new(&q4, Data { x, k: 1, y, sy: None });
        for linear in [vec![], all(4)] {
            pr.options.linear = linear;
            let f = pr.fit(&[1.0; 4]).unwrap();
            assert_eq!((f.status, f.rank), (Status::Interpolates, x.len()), "{:?} {f:?}", pr.options.linear);
        }
    }
}

/// How many of 100 random polynomials with p coefficients through n points don't end with `want`.
fn others(n: usize, p: usize, want: Status, noise: f64) -> usize {
    let (exact, diff) = (poly(p), PointModel::new(|x, b| b.iter().rev().fold(0.0, |s, b| s * x[0] + b)));
    let mut dice = Dice((100 * n + p) as u64);
    let mut bad = 0;
    for m in 0..100 {
        let x: Vec<f64> = (0..n).map(|i| (i as f64 + dice.within(0.1, 0.9)) * 5.0 / n as f64).collect();
        let b: Vec<f64> = (0..p).map(|_| dice.within(-2.0, 2.0)).collect();
        let y: Vec<f64> = x.iter().map(|x| b.iter().rev().fold(0.0, |s, b| s * x + b) + dice.within(-noise, noise)).collect();
        for way in 0..5 {
            let mut pr = Problem::new(if (m + way) % 2 == 0 { &exact } else { &diff }, Data { x: &x, k: 1, y: &y, sy: None });
            pr.options.linear = [vec![], (0..p).collect(), (0..p).collect(), (1..p).collect(), vec![0]][way].clone();
            pr.options.separable = [Separable::Full, Separable::Kaufman][way / 2 % 2];
            bad += usize::from(pr.fit(&vec![1.0; p]).unwrap().status != want);
        }
    }
    bad
}

#[test]
fn interpolates_whatever_is_eliminated() {
    let bad: Vec<_> = [(2, 3), (3, 4), (3, 5), (4, 6), (4, 4), (5, 5)].map(|(n, p)| others(n, p, Status::Interpolates, 10.0)).into();
    assert_eq!(bad, [0; 6]);
    // more rows than parameters and no noise: the same fault
    assert_eq!([others(8, 4, Status::Converged, 0.0), others(30, 4, Status::Converged, 0.0)], [0, 0]);
}

#[test]
fn large_units_with_elimination_are_flagged() {
    // SPEC.md, 4: the elimination sets c to 0 and 1, and this 1 is lost beside a held part of 5e20. Without it every unit is right
    let decay = PointModel::new(|x, b| b[0] * (-b[1] * x[0]).exp() + b[2]);
    let x: Vec<f64> = (0..10).map(|i| i as f64 * 0.5).collect();
    let noise = [0.03, -0.02, 0.01, -0.03, 0.02, 0.03, -0.01, -0.02, 0.02, -0.01];
    let fit = |u: f64, linear: Vec<usize>| {
        let y: Vec<f64> = x.iter().zip(noise).map(|(x, e)| u * (5.0 * (-0.7 * x).exp() + 1.0 + e)).collect();
        let mut pr = Problem::new(&decay, Data { x: &x, k: 1, y: &y, sy: None });
        (pr.options.fixed, pr.options.linear) = (vec![0], linear);
        let f = pr.fit(&[5.0 * u, 1.0, u]).unwrap();
        (f.status, f.params[1])
    };
    let (status, b1) = fit(1.0, vec![]);
    assert_eq!(status, Status::Converged);
    for (u, linear) in [(1e20, vec![]), (1e200, vec![]), (1.0, vec![2]), (1e10, vec![2]), (1e-200, vec![2])] {
        let (status, b) = fit(u, linear);
        assert_eq!(status, Status::Converged, "{u:e}");
        near(b, b1, 1e-9);
    }
    assert_eq!((fit(1e16, vec![2]).0, fit(1e20, vec![2]).0), (Status::Stalled, Status::Stalled));
}

#[test]
fn a_global_model_with_errors_in_x_is_refused() {
    let line = PointModel::new(|x, b| b[0] + b[1] * x[0]);
    let set = |y, map| DataSet { model: &line, x: &[0.0, 1.0, 2.0, 3.0], k: 1, y, sy: None, map };
    let g = GlobalModel::new(vec![set(&[1.0, 2.9, 5.1, 7.0], vec![0, 2]), set(&[2.0, 4.1, 5.9, 8.0], vec![1, 2])]).unwrap();
    for sx in [Some([0.0, 0.1].repeat(8)), Some(vec![0.0; 16]), None] {
        let d = OdrData { x: &g.x, k: g.k, sx: sx.as_deref(), y: Some(&g.y), sy: None };
        assert!(matches!(fit_odr(&g, d, &[1.0, 2.0, 2.0], &OdrOptions::default()), Err(Error::Model(_))));
    }
}

#[test]
fn a_sum_of_squares_that_overflows_at_the_start() {
    let m = PointModel::new(|_, b| b[0]);
    let e = Problem::new(&m, Data { x: &[0.0, 0.0], k: 1, y: &[1.0, 2.0], sy: None }).fit(&[1e200]).unwrap_err();
    assert_eq!(e, Error::NonFiniteStart);
    assert!(e.to_string().contains("sum of squares"));
}
