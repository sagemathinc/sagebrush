//! Fixed numbers for every output field, with each option. Where they come from:
//! - EXACT: x, y, z and the optimum in rational arithmetic, with a proof that no other optimum exists (check/fixed.py);
//! - published: the example in the documentation of scipy.optimize.linprog, Beale's example (its optimum -1/20 as in the literature);
//! - "by hand": small enough to follow in the comment;
//! - iteration counts (`the_path_is_fixed`): of this code. They are no claim, but every change of a pricing rule, a tolerance, a
//!   weight or the random order shows in them. Who changes the method on purpose writes the new numbers here.
mod common;
use common::*;
use lp_dual::*;
use VarStatus::*;

struct Exact {
    a: &'static [&'static [f64]],
    c: &'static [f64],
    rl: &'static [f64],
    ru: &'static [f64],
    l: &'static [f64],
    u: &'static [f64],
    x: &'static [f64],
    y: &'static [f64],
    z: &'static [f64],
    optimum: f64,
}

const EXACT: &[Exact] = &[
    Exact {
        a: &[
            &[0.0, 0.0, -3.9, 0.0, 0.0, 5.3, -4.2, -2.9, 0.0],
            &[-8.0, -7.9, 0.0, 0.0, -3.4, 0.0, -5.7, -1.7, -3.7],
            &[-0.1, 0.0, 0.0, -4.1, -5.7, 0.0, 0.0, 0.0, 9.7],
            &[3.9, -0.1, -3.5, 0.0, 8.2, 0.9, 0.0, -7.7, -1.2],
            &[0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, -4.8, -2.9],
            &[8.9, 3.5, -1.1, 8.8, 0.0, 0.0, -4.1, -4.3, 0.0],
        ],
        c: &[8.5, -0.7, -8.6, 5.7, 0.6, -6.6, 5.1, 0.3, 0.1],
        rl: &[32.3, -19.2, -INF, 19.1, -25.7, -INF],
        ru: &[45.7, INF, 54.9, 26.1, -25.7, 5.2],
        l: &[-INF, -6.0, -INF, -8.0, -2.0, -INF, -7.0, -INF, -INF],
        u: &[INF, 1.0, INF, -1.0, 5.0, INF, INF, 5.0, 8.0],
        x: &[8.278318078568505, -6.0, 12.576195924744322, -8.0, 5.0, 13.506600917844684, -7.0, 2.1509726751979192, 5.301838330706892],
        y: &[-2.050531914893617, 1.261460399783433, -0.9780021954406084, 4.742021276595745, -6.877396657547413, 0.0],
        z: &[0.0, 9.739739285948696, 0.0, 1.690190998693506, -39.5702216228329, 0.0, 3.678090236212376, 0.0, 0.0],
        optimum: -199.85767170711372,
    },
    Exact {
        a: &[
            &[6.9, 0.0, 0.0, 6.2, 0.0, 0.0, 0.0, 8.1, -9.5, -5.2, -2.4, 2.0, -5.6, 2.7],
            &[-6.4, 8.1, 0.0, -8.1, 2.2, 0.0, 0.0, 3.7, 0.0, 0.0, 1.6, 0.0, 0.0, -0.9],
            &[0.0, 0.0, 0.0, -4.3, 0.0, 0.0, -5.7, 5.0, 0.0, 6.2, 5.5, 6.5, -3.5, -1.0],
            &[2.1, 4.6, -2.5, 0.0, -6.4, 0.0, 3.4, 5.3, 0.0, 0.0, 0.0, -2.9, 0.0, 0.0],
            &[0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 9.4, -1.8, 0.0, 0.0, 4.2, -9.6, 4.1],
            &[1.9, 0.0, 0.0, -3.2, 0.0, 6.2, 0.0, -2.0, 0.0, -5.4, 0.0, -8.7, 0.3, 0.0],
            &[0.0, 1.5, 0.0, 8.4, 4.2, -2.2, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, -0.6, 0.0],
            &[0.0, 0.1, 6.5, 0.0, 0.4, 8.1, 0.0, 0.0, 0.0, 8.4, 9.6, 8.3, 0.0, 9.1],
            &[0.0, 0.0, 0.0, 0.0, 0.0, 3.6, 3.0, 0.0, 0.0, 0.0, -6.4, 9.8, 6.8, -9.5],
        ],
        c: &[-2.1, -7.1, 6.0, 5.5, 2.6, 6.0, -6.7, -4.8, 7.6, 8.8, -4.6, -5.2, -7.6, 4.5],
        rl: &[-INF, -INF, 61.3, -32.0, 47.5, 4.6, -24.0, 40.3, 41.9],
        ru: &[59.6, 64.4, 61.3, -19.0, INF, 14.4, -20.8, 53.7, 57.9],
        l: &[-INF, -INF, -INF, -INF, -INF, -INF, -5.0, -INF, -8.0, -INF, -INF, -INF, -INF, -6.0],
        u: &[INF, INF, INF, INF, 7.0, 9.0, INF, INF, -1.0, INF, 5.0, 7.0, 2.0, 1.0],
        x: &[-0.914807420137468, -0.3110899694642882, -16.05955836978122, -4.68762682050924, 7.0, 6.1080810476256815, 2.485443936462376, 0.160887572339486, -8.0, -2.7091926291956727, 5.0, 7.0, 0.19920241458241353, 1.0],
        y: &[-0.8813486206102981, -0.6549274349954726, 0.5350042507455612, -0.8100040530495187, 0.8456804250069722, 0.7846202156021167, 1.2465181181491913, 0.611536902673262, -0.29882066346064584],
        z: &[0.0, 0.0, 0.0, 0.0, -6.623176439822789, 0.0, 0.0, 0.0, 0.749412869214718, 0.0, -16.393082684383995, -8.13681784203377, 0.0, -5.045861024833965],
        optimum: -221.64054528952465,
    },
    Exact {
        a: &[
            &[0.0, 0.0, 0.0, 0.0, 0.0, 650.0, 7.0, -6.7, 0.0, 9.2, 0.0, 1700.0, 0.0, 510.0],
            &[0.0017, 0.0, -0.08, -9.5, -8.7, 0.51, 0.0, -0.0079, 0.0, -0.0068, 0.078, 0.0, 0.0, -0.13],
            &[0.0, 23.0, 660.0, -5100.0, -9200.0, 450.0, 0.0, -1.0, 0.0, -3.2, 0.0, 7200.0, 0.0, 980.0],
            &[-2.5, 0.0, 0.0, 0.0, 7600.0, -690.0, 4.6, -1.6, -3100.0, 0.0, -23.0, -6700.0, 2.7, 890.0],
            &[0.025, -0.37, -7.7, 0.0, 0.0, -4.6, 0.049, 0.0, -74.0, 0.029, 0.55, 0.0, 0.0, 6.1],
            &[-0.0082, 0.0, 0.11, -6.7, 0.0, 0.0, 0.0023, -0.001, 2.1, 0.0, -0.081, -9.7, 0.0, 0.0],
            &[0.0, -0.96, -9.7, 21.0, 0.0, 0.7, 0.0, 0.0, 0.0, -0.072, 0.0, 0.0, 0.0, 4.6],
            &[0.0, 0.0, 56.0, 640.0, -570.0, 0.0, -0.54, 0.0, -140.0, 0.0, -2.7, 0.0, 0.44, 0.0],
            &[0.1, 0.0, -10.0, -390.0, 0.0, -89.0, -0.24, 0.0, 710.0, 0.0, 0.0, -640.0, 0.0, 57.0],
        ],
        c: &[-0.08, 8.1, 12.0, 690.0, -840.0, 68.0, 0.84, -0.72, 780.0, 0.11, -8.9, 450.0, -0.3, -52.0],
        rl: &[-410.0, -0.007, 654.0, 28.0, -3.19, -0.323, 1.58, 71.8, 48.2],
        ru: &[-310.0, 0.053, 766.0, 110.0, -2.57, -0.323, 3.56, 71.8, INF],
        l: &[20.0, -INF, -INF, -0.02, -INF, -0.6, -60.0, -50.0, -0.01, -60.0, -INF, -0.01, -INF, -INF],
        u: &[INF, 4.0, 0.5, 0.05, INF, 0.1, INF, 20.0, INF, INF, INF, 0.06, INF, 0.7],
        x: &[20.0, -6.955379304385077, 0.5, -0.02, 0.012733855138310933, 0.06780937439751265, -60.0, 20.0, 0.025949474433399337, -3.000735714823169, 1.7460317742218339, 0.01062529098950207, 90.46706736343656, 0.41072094222713024],
        y: &[-0.021049930987692, -48.21303843926722, 0.07671920514072801, -0.08490685413390292, -4.473078607615246, 62.5457321807072, -4.875436663485015, -0.16079884963286842, 0.04496205449758597],
        z: &[0.4099007936344186, 0.0, -121.6518337979252, 1265.131121607692, 0.0, 0.0, 1.3772062279649895, -1.238503570580557, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0],
        optimum: -175.96937514338865,
    },
];

fn go(p: &Problem, o: &Options, start: Option<&Basis>) -> Solution {
    let s = solve(p, o, start, &mut || false).unwrap();
    check_with(p, &s, o);
    s
}

fn near(a: &[f64], b: &[f64], tol: f64) {
    assert_eq!(a.len(), b.len());
    for (a, b) in a.iter().zip(b) {
        assert!((a - b).abs() <= tol * (1.0 + b.abs()), "{a} is not {b}");
    }
}

fn unscaled() -> Options {
    Options { scale: false, ..Options::default() }
}

#[test]
fn exact_solutions() {
    for (k, e) in EXACT.iter().enumerate() {
        let a: Vec<Vec<f64>> = e.a.iter().map(|r| r.to_vec()).collect();
        let p = dense(&a, e.c, e.rl, e.ru, e.l, e.u);
        for (scale, perturb, seed) in [(true, true, 1), (false, true, 1), (true, false, 1), (false, false, 1), (true, true, 9)] {
            let s = go(&p, &Options { scale, perturb, seed, ..Options::default() }, None);
            assert_eq!(s.status, Status::Optimal, "{k}");
            assert_eq!(s.proof, Proof::None);
            near(&s.x, e.x, 1e-12);
            near(&s.y, e.y, 1e-12);
            near(&s.z, e.z, 1e-11);
            near(&[s.objective], &[e.optimum], 1e-13);
            // the basis: strictly between the bounds is basic, else the side
            let side = |v: f64, l: f64, u: f64| if v == l { AtLower } else if v == u { AtUpper } else { Basic };
            let cols: Vec<VarStatus> = (0..p.n).map(|j| side(e.x[j], e.l[j], e.u[j])).collect();
            assert_eq!(s.basis.cols, cols, "{k}");
            for i in 0..p.m {
                let right = if e.y[i] == 0.0 { Basic } else if e.y[i] > 0.0 || e.rl[i] == e.ru[i] { AtLower } else { AtUpper };
                assert_eq!(s.basis.rows[i], right, "{k}");
            }
            assert!(s.residuals.primal <= 1e-10 && s.residuals.dual <= 1e-10 && s.residuals.gap <= 1e-9, "{:?}", s.residuals);
        }
    }
}

#[test]
fn published_examples() {
    // documentation of scipy.optimize.linprog 1.18: fun -22, x = (10, -3), marginals (0, -1); lower.marginals (0, 6)
    let p = dense(&[vec![-3.0, 1.0], vec![1.0, 2.0]], &[-1.0, 4.0], &[-INF; 2], &[6.0, 4.0], &[-INF, -3.0], &[INF; 2]);
    let s = go(&p, &Options::default(), None);
    assert_eq!((&s.x[..], &s.y[..], &s.z[..], s.objective), (&[10.0, -3.0][..], &[0.0, -1.0][..], &[0.0, 6.0][..], -22.0));
    assert_eq!(s.basis, Basis { cols: vec![Basic, AtLower], rows: vec![Basic, AtUpper] });
    assert_eq!(s.residuals, Residuals::default());
    // the page goes on with b[1] = 4.05: -22.05, and with b[0] = 6 - 39: -22
    for (b, optimum) in [([6.0, 4.05], -22.05), ([-33.0, 4.0], -22.0)] {
        let s = go(&Problem { ru: b.to_vec(), ..p.clone() }, &Options::default(), Some(&s.basis));
        near(&[s.objective], &[optimum], 1e-14);
        assert_eq!(s.iterations, 0);
    }
    // Beale: optimum -1/20; x = (1/25, 0, 1, 0), y = (0, -3/2), z = (0, 15, -1/20, 21/2) by hand from the basis (x1, row 1)
    let a = [vec![0.25, -60.0, -1.0 / 25.0, 9.0], vec![0.5, -90.0, -1.0 / 50.0, 3.0]];
    let p = dense(&a, &[-0.75, 150.0, -1.0 / 50.0, 6.0], &[-INF; 2], &[0.0; 2], &[0.0; 4], &[INF, INF, 1.0, INF]);
    let s = go(&p, &Options::default(), None);
    near(&s.x, &[0.04, 0.0, 1.0, 0.0], 1e-15);
    near(&s.y, &[0.0, -1.5], 1e-15);
    near(&s.z, &[0.0, 15.0, -0.05, 10.5], 1e-14);
    near(&[s.objective], &[-0.05], 1e-15);
}

#[test]
fn numbers_of_a_stopped_run() {
    // By hand. No iteration: the logical basis, x at the lower bound, without one at the upper, without both at 0, y = 0, z = c.
    // x = (2, -3, 0, 5): row 1 is 2 - 3 = -1 >= 4, violated by 5; row 2 is 2 x1 + x4 = 9 <= 1, violated by 8.
    let p = dense(
        &[vec![1.0, 1.0, 0.0, 0.0], vec![2.0, 0.0, 1.0, 1.0]],
        &[1.0, -2.0, 0.0, 7.0],
        &[4.0, -INF],
        &[INF, 1.0],
        &[2.0, -INF, -INF, 5.0],
        &[INF, -3.0, INF, 5.0],
    );
    let o = Options { max_iterations: 0, ..Options::default() };
    let s = go(&p, &o, None);
    assert_eq!((s.status, s.iterations, &s.proof), (Status::Limit, 0, &Proof::None));
    assert_eq!((&s.x[..], &s.y[..], &s.z[..]), (&[2.0, -3.0, 0.0, 5.0][..], &[0.0; 2][..], &[1.0, -2.0, 0.0, 7.0][..]));
    assert_eq!(s.basis, Basis { cols: vec![AtLower, AtUpper, Free, AtLower], rows: vec![Basic; 2] });
    // c'x = 2 + 6 + 35 = 43, as is the dual objective; every multiplier has the right sign
    assert_eq!((s.objective, s.residuals), (43.0, Residuals { primal: 8.0, dual: 0.0, gap: 0.0 }));
    // a stop at the first call gives the same numbers
    let t = solve(&p, &Options::default(), None, &mut || true).unwrap();
    check(&p, &t);
    assert_eq!((t.status, t.iterations, t.x, t.objective, t.residuals), (Status::Cancelled, 0, s.x, 43.0, s.residuals));
    // costs of the wrong sign: x = (0, 4), row x1 + x2 = 4 <= 9; min -3 x1 + 2 x2 with x1 >= 0, x2 <= 4 without other bounds.
    // Both signs are wrong, the largest is 3; c'x = 8 and the dual objective, without infinite sides, is 0
    let p = dense(&[vec![1.0, 1.0]], &[-3.0, 2.0], &[-INF], &[9.0], &[0.0, -INF], &[INF, 4.0]);
    let s = go(&p, &o, None);
    assert_eq!((&s.x[..], s.objective, s.residuals), (&[0.0, 4.0][..], 8.0, Residuals { primal: 0.0, dual: 3.0, gap: 8.0 }));
    // below a lower bound only: a warm start with a basic x1 at 1 <= 2, by hand: x1 = 1 - x2 = 1
    let p = dense(&[vec![1.0, 1.0]], &[1.0, 1.0], &[1.0], &[1.0], &[2.0, 0.0], &[3.0, 1.0]);
    let start = Basis { cols: vec![Basic, AtLower], rows: vec![AtLower] };
    let s = go(&p, &o, Some(&start));
    assert_eq!((s.status, &s.x[..], s.residuals.primal), (Status::Limit, &[1.0, 0.0][..], 1.0));
}

#[test]
fn numbers_of_the_proofs() {
    // By hand. x1 + 2 x2 >= 7 with 0 <= x <= (1, 2): y = 1, z = (-1, -2), 7 - 1 - 4 = 2
    let p = dense(&[vec![1.0, 2.0]], &[0.0; 2], &[7.0], &[INF], &[0.0; 2], &[1.0, 2.0]);
    let s = go(&p, &Options::default(), None);
    let Proof::Farkas { y, z, margin, radius } = &s.proof else { panic!("{s:?}") };
    assert_eq!((s.status, &y[..], &z[..], *radius), (Status::Infeasible, &[1.0][..], &[-1.0, -2.0][..], INF));
    assert!(*margin <= 2.0 && *margin > 2.0 - 2e-14, "{margin}");
    // two rows: 2 x1 + 4 x2 >= 8, x1 + 2 x2 <= 3, free: y = (1, -2) up to a factor, 8 - 6 = 2; whole numbers are given
    let p = dense(&[vec![2.0, 4.0], vec![1.0, 2.0]], &[0.0; 2], &[8.0, -INF], &[INF, 3.0], &[-INF; 2], &[INF; 2]);
    let s = go(&p, &Options::default(), None);
    let Proof::Farkas { y, z, margin, radius } = &s.proof else { panic!("{s:?}") };
    assert_eq!((s.status, &y[..], &z[..], *radius), (Status::Infeasible, &[1.0, -2.0][..], &[0.0; 2][..], INF));
    assert!(*margin <= 2.0 && *margin > 2.0 - 1e-14, "{margin}");
    // x1 - x2 >= 1, (1 + e) x2 >= x1, x >= 0, e = 9e-10: y = (1, 1), z = (0, -e), margin 1, radius 1 / e
    let e = 1.0 + 9e-10 - 1.0;
    let p = dense(&[vec![1.0, -1.0], vec![-1.0, 1.0 + 9e-10]], &[1.0, 1.0], &[1.0, 0.0], &[INF; 2], &[0.0; 2], &[INF; 2]);
    let s = go(&p, &Options::default(), None);
    let Proof::Farkas { y, z, margin, radius } = &s.proof else { panic!("{s:?}") };
    assert_eq!((s.status, &y[..], &z[..]), (Status::InfeasibleWithin, &[1.0, 1.0][..], &[0.0, -e][..]));
    assert!(*margin <= 1.0 && *margin > 1.0 - 1e-14 && *radius <= 1.0 / e && *radius > (1.0 - 2e-10) / e, "{margin} {radius}");
    // min -x1 - x2, x1 - 2 x2 = 1, x >= 0: the only ray is (2, 1), cost -3; from the vertex (1, 0)
    let p = dense(&[vec![1.0, -2.0]], &[-1.0, -1.0], &[1.0], &[1.0], &[0.0; 2], &[INF; 2]);
    let s = go(&p, &Options::default(), None);
    assert_eq!((s.status, &s.proof), (Status::Unbounded, &Proof::Ray { d: vec![2.0, 1.0], cost: -3.0, defect: 0.0 }));
    assert_eq!((&s.x[..], s.objective), (&[1.0, 0.0][..], -1.0));
    // x2 is boxed and the row stops x1, so that x3 is the only ray
    let p = dense(&[vec![4.0, 1.0, 0.0]], &[-1.0, -1.0, -5.0], &[-INF], &[8.0], &[0.0; 3], &[INF, 2.0, INF]);
    let s = go(&p, &Options::default(), None);
    assert_eq!((s.status, &s.proof), (Status::Unbounded, &Proof::Ray { d: vec![0.0, 0.0, 1.0], cost: -5.0, defect: 0.0 }));
    // min -x, 1e-10 x <= 1, not scaled: d = 1, and Ad leaves the cone by 1e-10
    let p = dense(&[vec![1e-10]], &[-1.0], &[-INF], &[1.0], &[0.0], &[INF]);
    let s = go(&p, &unscaled(), None);
    let Proof::Ray { d, cost, defect } = &s.proof else { panic!("{s:?}") };
    assert_eq!((s.status, &d[..], *cost), (Status::NearUnbounded, &[1.0][..], -1.0));
    assert!(*defect >= 1e-10 && *defect < 1e-10 * (1.0 + 1e-14));
    // crossed bounds: the first row before the first column; nothing is computed
    let p = dense(&[vec![1.0, 1.0], vec![1.0, 0.0]], &[3.0, 4.0], &[0.0, 2.0], &[1.0; 2], &[0.0, 5.0], &[1.0, 4.0]);
    let s = go(&p, &Options::default(), None);
    assert_eq!((s.status, &s.proof, s.iterations), (Status::Infeasible, &Proof::CrossedRow(1), 0));
    assert_eq!(s.residuals, Residuals { primal: INF, dual: INF, gap: INF });
    let s = go(&Problem { rl: vec![0.0; 2], ..p }, &Options::default(), None);
    assert_eq!((s.status, &s.proof), (Status::Infeasible, &Proof::CrossedCol(1)));
}

#[test]
fn errors_and_limits_of_the_input() {
    let good = dense(&[vec![1.0, 0.0], vec![2.0, 1.0]], &[1.0, 1.0], &[1.0; 2], &[2.0; 2], &[0.0; 2], &[3.0; 2]);
    assert_eq!(good.validate(), Ok(()));
    let bad = |f: &dyn Fn(&mut Problem)| {
        let mut p = good.clone();
        f(&mut p);
        let e = p.validate().unwrap_err();
        assert_eq!(solve(&p, &Options::default(), None, &mut || false).unwrap_err(), e);
        e
    };
    let most = 1usize << 30;
    // 2^30 itself passes the first test and fails at the next one, before anything is allocated
    for (e, right, text) in [
        (bad(&|p| p.m = most + 1), LpError::Size("m or n"), "the length of m or n does not agree with the size of the problem"),
        (bad(&|p| p.n = most + 1), LpError::Size("m or n"), "the length of m or n does not agree with the size of the problem"),
        (bad(&|p| p.m = most), LpError::Size("rl"), "the length of rl does not agree with the size of the problem"),
        (bad(&|p| p.n = most), LpError::Size("colptr"), "the length of colptr does not agree with the size of the problem"),
        (bad(&|p| p.values.truncate(1)), LpError::Size("values"), "the length of values does not agree with the size of the problem"),
        (bad(&|p| p.c.truncate(1)), LpError::Size("c"), "the length of c does not agree with the size of the problem"),
        (bad(&|p| p.l.truncate(1)), LpError::Size("l"), "the length of l does not agree with the size of the problem"),
        (bad(&|p| p.ru.truncate(1)), LpError::Size("ru"), "the length of ru does not agree with the size of the problem"),
        (bad(&|p| p.colptr[2] = 2), LpError::ColPtr(2), "the column pointers are not valid at column 2"),
        (bad(&|p| p.rowind[1] = 2), LpError::RowIndex(1), "the row index of entry 1 is out of range"),
        (bad(&|p| p.rowind[1] = 0), LpError::Duplicate { row: 0, col: 0 }, "row 0 appears twice in column 0"),
        (bad(&|p| p.c[1] = -INF), LpError::NotFinite("c", 1), "c[1] is not finite"),
        (bad(&|p| p.l[1] = INF), LpError::Bound("l", 1), "l[1] is not a valid bound"),
        (bad(&|p| p.u[0] = -INF), LpError::Bound("u", 0), "u[0] is not a valid bound"),
        (bad(&|p| p.rl[0] = f64::NAN), LpError::Bound("rl", 0), "rl[0] is not a valid bound"),
        (bad(&|p| p.ru[0] = f64::NAN), LpError::Bound("ru", 0), "ru[0] is not a valid bound"),
    ] {
        assert_eq!((&e, e.to_string().as_str()), (&right, text));
    }
    // tolerances: the ends 1e-10 and 1e-3 are allowed
    for (t, ok) in [(1e-10, true), (1e-3, true), (0.99e-10, false), (1.01e-3, false), (f64::NAN, false)] {
        for o in [Options { primal_tol: t, ..Options::default() }, Options { dual_tol: t, ..Options::default() }] {
            let s = solve(&good, &o, None, &mut || false);
            assert_eq!(s.err(), if ok { None } else { Some(LpError::Tolerance) }, "{t}");
        }
    }
    assert_eq!(LpError::Tolerance.to_string(), "a tolerance is outside [1e-10, 1e-3]");
    // a start needs the right lengths and m basic members
    for (cols, rows) in [(vec![AtLower; 3], vec![Basic; 2]), (vec![AtLower; 2], vec![Basic; 1]), (vec![AtLower; 2], vec![Basic, AtLower])] {
        let e = solve(&good, &Options::default(), Some(&Basis { cols, rows }), &mut || false).unwrap_err();
        assert_eq!((&e, e.to_string().as_str()), (&LpError::Basis, "the starting basis does not fit the problem"));
    }
    let o = Options::default();
    assert_eq!((o.max_iterations, o.primal_tol, o.dual_tol, o.scale, o.perturb, o.seed), (usize::MAX, 1e-7, 1e-7, true, true, 1));
}

/// Sparse, with integers up to 3 (`wide` = 0) or in units of 10^-wide to 10^wide by rows and columns; every kind of bound around an
/// integral point, so that it is feasible. With `free` a third of the columns has no bound; costs from a dual point: an optimum exists.
fn mixed(g: &mut Rng, m: usize, n: usize, per: i64, wide: i64, free: bool) -> Problem {
    let unit = |g: &mut Rng| 10f64.powi(g.int(-wide, wide) as i32);
    let (r, s): (Vec<f64>, Vec<f64>) = ((0..m).map(|_| unit(g)).collect(), (0..n).map(|_| unit(g)).collect());
    let a: Vec<Vec<f64>> = (0..m)
        .map(|i| (0..n).map(|j| if g.below(per) == 0 { g.int(-3, 3) * r[i] * s[j] } else { 0.0 }).collect())
        .collect();
    let x: Vec<f64> = (0..n).map(|_| g.int(-4, 4)).collect();
    let (mut l, mut u, mut z) = (vec![-INF; n], vec![INF; n], vec![0.0; n]);
    for j in 0..n {
        let kind = if free && j % 3 == 0 { 3 } else { g.below(3) };
        if kind == 0 || kind == 2 {
            (l[j], z[j]) = ((x[j] - g.int(0, 3)) / s[j], g.int(0, 5));
        }
        if kind == 1 || kind == 2 {
            (u[j], z[j]) = ((x[j] + g.int(0, 3)) / s[j], z[j] - g.int(0, 5));
        }
    }
    let (mut rl, mut ru, mut y) = (vec![-INF; m], vec![INF; m], vec![0.0; m]);
    for i in 0..m {
        let v: f64 = (0..n).map(|j| a[i][j] * x[j] / s[j]).sum();
        let kind = g.below(4);
        if kind != 1 {
            (rl[i], y[i]) = (v - r[i] * g.int(0, 2), g.int(0, 4));
        }
        if kind != 0 {
            (ru[i], y[i]) = (v + r[i] * g.int(0, 2), y[i] - g.int(0, 4));
        }
    }
    let c: Vec<f64> = (0..n).map(|j| z[j] * s[j] + (0..m).map(|i| a[i][j] * y[i] / r[i]).sum::<f64>()).collect();
    dense(&a, &c, &rl, &ru, &l, &u)
}

/// n x n assignment with costs 0 to `most`.
fn assignment(g: &mut Rng, n: usize, most: i64) -> Problem {
    let mut a = vec![vec![0.0; n * n]; 2 * n];
    for k in 0..n * n {
        (a[k / n][k], a[n + k % n][k]) = (1.0, 1.0);
    }
    let c: Vec<f64> = (0..n * n).map(|_| g.int(0, most)).collect();
    dense(&a, &c, &vec![1.0; 2 * n], &vec![1.0; 2 * n], &vec![0.0; n * n], &vec![INF; n * n])
}

#[test]
fn the_path_is_fixed() {
    let mut g = Rng(31);
    let sparse = mixed(&mut g, 40, 70, 6, 0, false);
    let free = mixed(&mut g, 40, 60, 6, 0, true);
    let units = mixed(&mut g, 40, 60, 5, 2, true);
    let full = mixed(&mut g, 45, 60, 1, 0, true);
    let ties = assignment(&mut g, 22, 3);
    // one row over boxed columns: one long step of the ratio test
    let mut row = mixed(&mut g, 2, 300, 1, 0, false);
    (row.l, row.u) = (vec![0.0; 300], (0..300).map(|_| g.int(1, 9)).collect());
    (row.rl, row.ru) = (vec![400.0, -INF], vec![INF, 300.0]);
    row.c = (0..300).map(|_| g.int(1, 99)).collect();
    let o = Options::default();
    let plain = Options { perturb: false, ..o.clone() };
    let mut seen = Vec::new();
    for (name, p) in [("sparse", &sparse), ("free", &free), ("units", &units), ("full", &full), ("ties", &ties), ("row", &row)] {
        // default, no scaling, no perturbation, another seed
        let of: Vec<Solution> = [o.clone(), unscaled(), plain.clone(), Options { seed: 2, ..o.clone() }].iter().map(|o| go(p, o, None)).collect();
        assert!(of.iter().all(|s| s.status == Status::Optimal), "{name}");
        near(&of.iter().map(|s| s.objective).collect::<Vec<_>>(), &[of[0].objective; 4], 1e-9);
        // other costs from the last basis: primal steps, as that basis stays feasible
        let mut q = p.clone();
        q.c.iter_mut().for_each(|c| *c = -0.5 * *c + g.int(0, 3));
        (q.l, q.u) = (q.l.iter().map(|v| v.max(-1e3)).collect(), q.u.iter().map(|v| v.min(1e3)).collect());
        let warm = go(&q, &plain, Some(&of[0].basis));
        let cold = go(&q, &o, None);
        assert!(warm.status == Status::Optimal, "{name}");
        near(&[warm.objective], &[cold.objective], 1e-9);
        seen.push((name, of.iter().map(|s| s.iterations).collect::<Vec<_>>(), warm.iterations));
    }
    let right: [(&str, [usize; 4], usize); 6] = [
        ("sparse", [56, 56, 56, 64], 112),
        ("free", [47, 47, 47, 47], 65),
        ("units", [64, 77, 64, 64], 88),
        ("full", [64, 64, 64, 64], 63),
        ("ties", [51, 51, 43, 43], 101),
        ("row", [1, 1, 1, 1], 249),
    ];
    for ((name, cold, warm), right) in seen.iter().zip(&right) {
        assert_eq!((*name, &cold[..], *warm), (right.0, &right.1[..], right.2), "all: {seen:?}");
    }
}

/// Covering: 2 m columns with up to 4 entries of 1 to 5, A x >= b, x >= 0.
fn covering(g: &mut Rng, m: usize) -> Problem {
    let mut a = vec![vec![0.0; 2 * m]; m];
    for j in 0..2 * m {
        for i in [j % m, g.below(m as i64) as usize, g.below(m as i64) as usize, g.below(m as i64) as usize] {
            a[i][j] = g.int(1, 5);
        }
    }
    let c: Vec<f64> = (0..2 * m).map(|_| g.int(1, 30)).collect();
    let b: Vec<f64> = (0..m).map(|_| g.int(1, 40)).collect();
    dense(&a, &c, &b, &vec![INF; m], &vec![0.0; 2 * m], &vec![INF; 2 * m])
}

/// A x <= 0, x >= 0, with costs z - A'y for some y, z >= 0: the optimum is 0, and every vertex is at 0.
fn cone(g: &mut Rng, m: usize, n: usize) -> Problem {
    let a: Vec<Vec<f64>> = (0..m).map(|_| (0..n).map(|_| if g.below(5) == 0 { g.int(-3, 4) } else { 0.0 }).collect()).collect();
    let y: Vec<f64> = (0..m).map(|_| g.int(0, 5)).collect();
    let c: Vec<f64> = (0..n).map(|j| g.int(0, 3) - (0..m).map(|i| a[i][j] * y[i]).sum::<f64>()).collect();
    dense(&a, &c, &vec![-INF; m], &vec![0.0; m], &vec![0.0; n], &vec![INF; n])
}

/// Numbers d 10^k with |d| <= 9 and |k| <= reach.
fn rough(g: &mut Rng, m: usize, n: usize, reach: i64) -> Problem {
    let num = |g: &mut Rng| g.int(-9, 9) * 10f64.powi(g.int(-reach, reach) as i32);
    let a: Vec<Vec<f64>> = (0..m).map(|_| (0..n).map(|_| if g.below(3) == 0 { num(g) } else { 0.0 }).collect()).collect();
    let side = |g: &mut Rng, k: usize| -> (Vec<f64>, Vec<f64>) {
        (0..k)
            .map(|_| {
                let (x, y) = (num(g), num(g));
                [(x.min(y), x.max(y)), (x, INF), (-INF, x), (0.0, INF)][g.below(4) as usize]
            })
            .unzip()
    };
    let ((rl, ru), (l, u)) = (side(g, m), side(g, n));
    let c: Vec<f64> = (0..n).map(|_| num(g)).collect();
    dense(&a, &c, &rl, &ru, &l, &u)
}

/// As `the_path_is_fixed`, for rules that ordinary problems do not reach.
#[test]
fn the_path_of_rare_rules_is_fixed() {
    let o = Options::default();
    let slack = |p: &Problem| Basis { cols: vec![AtLower; p.n], rows: vec![Basic; p.m] };
    // weights that turn out too small: other right-hand sides from the last basis
    let mut g = Rng(1);
    let p = covering(&mut g, 60);
    let last = go(&p, &o, None).basis;
    let q = Problem { rl: (0..60).map(|_| g.int(1, 40)).collect(), ..p };
    let weights = go(&q, &o, Some(&last));
    near(&[weights.objective], &[go(&q, &o, None).objective], 1e-12);
    // more than 300 primal steps of length 0: the bounds are widened
    let p = cone(&mut Rng(1), 300, 600);
    let stall = go(&p, &o, Some(&slack(&p)));
    assert_eq!((stall.status, stall.objective), (Status::Optimal, 0.0));
    // sides that differ by 1e-6: Harris's tolerance decides which of them stops the primal step
    let mut g = Rng(1);
    let mut p = cone(&mut g, 20, 25);
    p.ru.iter_mut().for_each(|v| *v = g.int(0, 9) * 1e-6);
    let tight = go(&p, &o, Some(&slack(&p)));
    // badly scaled: cost shifts, and the later rounds with smaller tolerances
    let shift = go(&rough(&mut Rng(6), 10, 12, 2), &o, None);
    let rounds = go(&rough(&mut Rng(3), 20, 25, 4), &o, None);
    let seen = [&weights, &stall, &tight, &shift, &rounds].map(|s| (s.status, s.iterations));
    use Status::*;
    assert_eq!(seen, [(Optimal, 27), (Optimal, 663), (Optimal, 17), (Infeasible, 8), (Numerical, 158)]);
}
