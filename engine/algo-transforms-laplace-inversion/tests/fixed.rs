//! Every public function against fixed numbers of tests/values/mod.rs (check/gen_values.py, mpmath, 50 digits).
//! Few nodes on purpose: the sums have not converged, so each constant of a formula matters.
#[allow(dead_code)]
mod values;
use quad_laplace_inversion::*;
use values::*;

fn near(a: f64, b: f64, tol: f64, what: &str) {
    assert!((a - b).abs() <= tol * b.abs().max(1e-3), "{what}: {a:e} instead of {b:e}");
}
fn nearc(a: C64, b: (f64, f64), tol: f64, what: &str) {
    let d = (a - c64(b.0, b.1)).abs();
    assert!(d <= tol * b.0.hypot(b.1).max(1e-3), "{what}: {a:?} instead of {b:?}");
}
fn f(s: C64) -> C64 {
    (s + C64::ONE).recip()
}
fn g(s: C64) -> C64 {
    (s - c64(-0.5, 2.0)).recip()
}
fn erfc(s: C64) -> C64 {
    (-s.sqrt()).exp() / s
}
const T: f64 = 1.5;
const FAR: [C64; 1] = [c64(-1.0, 0.0)];
fn opts() -> Options<'static> {
    Options { abscissa: Some(0.25), singularities: &FAR, abs_tol: 1e-3, rel_tol: 0.0, ..Options::default() }
}

#[test]
fn contours() {
    use ContourKind::*;
    let c = |k, n, t0, t1, d| Contour::new(k, n, t0, t1, 0.25, d).unwrap();
    let all: [(Contour, &[(f64, f64)], &[(f64, f64)]); 4] = [
        (c(Cotangent, 8, 2.0, 2.0, 0.0), &COT_Z, &COT_W),
        (c(FixedTalbot, 6, 2.0, 2.0, 0.0), &FIX_Z, &FIX_W),
        (c(Parabola, 5, 1.0, 3.0, 0.0), &PAR_Z, &PAR_W),
        (c(Hyperbola, 5, 1.0, 3.0, 0.3), &HYP_Z, &HYP_W),
    ];
    for (k, (c, z, w)) in all.iter().enumerate() {
        assert_eq!((c.nodes().len(), c.weights().len()), (z.len(), w.len()));
        for j in 0..z.len() {
            nearc(c.nodes()[j], z[j], 2e-7, &format!("node {k} {j}"));
            nearc(c.weights()[j], w[j], 2e-7, &format!("weight {k} {j}"));
        }
        // the contour itself: nodes are on it, so points right of them are outside, left of them inside
        for &n in c.nodes() {
            assert!(!c.encloses(n + c64(1e-6, 0.0)) && c.encloses(n - c64(1e-6, 0.0)), "side {k} {n:?}");
            assert!(!c.encloses(n.conj() + c64(1e-6, 0.0)) && c.encloses(n.conj() - c64(1e-6, 0.0)));
        }
    }
    // alpha comes from a golden section: half the digits
    near(all[3].0.alpha(), HYP_ALPHA_STEP_SCALE[0], 1e-7, "alpha");
    near(all[3].0.step(), HYP_ALPHA_STEP_SCALE[1], 1e-7, "h");
    near(all[3].0.scale(), HYP_ALPHA_STEP_SCALE[2], 1e-7, "mu");
    near(all[2].0.step(), PAR_STEP_SCALE[0], 1e-15, "h");
    near(all[2].0.scale(), PAR_STEP_SCALE[1], 1e-15, "mu");
    // N > |Im p| t / (0.2645 pi), M > |Im p| t / (0.4 pi)
    near(Contour::min_nodes(Cotangent, -3.0, 2.0), 7.220640140275025, 1e-14, "N");
    near(Contour::min_nodes(FixedTalbot, 3.0, 2.0), 4.7746482927568605, 1e-14, "M");
    assert_eq!(Contour::min_nodes(Hyperbola, 3.0, 2.0), 0.0);
    // the published rates B = 2.3157 and 0.7152 for windows 1 and 50
    let a = c(Hyperbola, 10, 1.0, 1.0, 0.0);
    let b = c(Hyperbola, 10, 1.0, 50.0, 0.0);
    let rate = |c: &Contour| (std::f64::consts::PI.powi(2) - 2.0 * std::f64::consts::PI * c.alpha()) / (10.0 * c.step());
    near(rate(&a), HYP_RATES[0], 1e-13, "rate");
    near(rate(&b), HYP_RATES[1], 1e-13, "rate");
    // the published optimum for one time: alpha = 1.1721, h = 1.0818/n, mu = 4.4921 n/t
    let h = c(Hyperbola, 10, 2.0, 2.0, 0.0);
    near(h.alpha(), 1.1721, 1e-4, "alpha");
    near(h.scale(), 4.4921 * 5.0, 1e-4, "mu");
}

#[test]
fn talbot_values() {
    use ContourKind::*;
    // M or N, the value and the estimate from two other rules
    for (kind, n, v, finer, evals) in [
        (Cotangent, 12, TAL_COT, TAL_COT_FINER, 12),
        (FixedTalbot, 9, TAL_FIX, TAL_FIX_FINER, 31),
        (Parabola, 8, TAL_PAR, TAL_PAR_FINER, 31),
        (Hyperbola, 8, TAL_HYP, TAL_HYP_FINER, 31),
    ] {
        let o = Options { contour: kind, n: Some(n), ..opts() };
        let r = talbot(&mut f, &[T], &o).unwrap();
        nearc(r.values[0], v[0], 1e-9, "real f");
        near(r.errors[0], v[1].0, 1e-6, "estimate");
        // N = 4 is so far off that N = 12 and 8 alone do not confirm each other
        let status = if kind == Cotangent { Status::ToleranceNotMet } else { Status::Converged };
        assert_eq!((r.status[0], r.evaluations), (status, evals));
        // at finer tolerances the older difference counts less
        for (j, abs_tol) in [5e-6, 1e-8].into_iter().enumerate() {
            let o = Options { abs_tol, ..o };
            near(talbot(&mut f, &[T], &o).unwrap().errors[0], finer[j], 1e-6, "estimate, finer");
            near(talbot(&mut g, &[T], &Options { real: false, ..o }).unwrap().errors[0], finer[2 + j], 1e-6, "estimate, finer");
        }
        let r = talbot(&mut g, &[T], &Options { real: false, ..o }).unwrap();
        nearc(r.values[0], v[2], 1e-9, "complex f");
        near(r.errors[0], v[3].0, 1e-6, "estimate");
        assert_eq!(r.status[0], Status::ToleranceNotMet);
        assert_eq!(r.evaluations, if kind == Cotangent { 24 } else { 59 });
    }
    // here N = 24 and 20 agree by accident: the estimate comes from N = 16
    let pair = [c64(-0.1, 3.0), c64(-0.1, -3.0)];
    let o = Options { singularities: &pair, n: Some(24), abscissa: Some(0.0), ..opts() };
    let mut osc = |s: C64| ((s - pair[0]) * (s - pair[1])).recip();
    let r = talbot(&mut osc, &[ACCIDENT_T_V_E[0]], &o).unwrap();
    near(r.values[0].re, ACCIDENT_T_V_E[1], 1e-10, "accident");
    near(r.errors[0], ACCIDENT_T_V_E[2], 1e-6, "accident, estimate");
    // the same for Euler, M = 10, 8, 6
    let r = euler(&mut osc, &[EULER_ACCIDENT_T_V_E[0]], &Options { n: Some(10), ..o }).unwrap();
    near(r.values[0].re, EULER_ACCIDENT_T_V_E[1], 1e-10, "accident");
    near(r.errors[0] * 1e3, EULER_ACCIDENT_T_V_E[2] * 1e3, 1e-4, "accident, estimate");
}

#[test]
fn intervals() {
    for (contour, v, e) in [(ContourKind::Parabola, INT_PAR, INT_PAR_ERR), (ContourKind::Hyperbola, INT_HYP, INT_HYP_ERR)] {
        let o = Options { contour, n: Some(8), abs_tol: 1e-2, ..opts() };
        let r = talbot_interval(&mut f, &[4.0, 1.0, 2.0], &o).unwrap();
        for (k, j) in [(1, 0), (2, 1), (0, 2)] {
            nearc(r.values[k], v[j], 1e-8, "interval");
            near(r.errors[k], e[j], 1e-5, "interval estimate");
        }
        assert_eq!((r.status.clone(), r.evaluations), (vec![Status::Unverified; 3], 9 + 7 + 8));
        // 8 nodes are fewer than the automatic choice takes for 1e-6
        let r = talbot_interval(&mut f, &[4.0, 1.0, 2.0], &Options { n: Some(30), ..o }).unwrap();
        assert_eq!(r.status, vec![Status::Converged; 3]);
        // at 1e-6 and finer the estimate only has to be within the target
        let error = |n| talbot_interval(&mut f, &[1.0, 4.0], &Options { n: Some(n), ..o }).unwrap().errors[0];
        let status = |n, abs_tol| talbot_interval(&mut f, &[1.0, 4.0], &Options { n: Some(n), abs_tol, ..o }).unwrap().status[0];
        let n = (24..60).find(|&n| error(n) < 5e-7).unwrap();
        assert_eq!((status(n, 2.0 * error(n)), status(n, 0.5 * error(n))), (Status::Converged, Status::ToleranceNotMet));
    }
    // n = 4: 5 and 6 give the estimate
    for (contour, v) in [(ContourKind::Parabola, INT_PAR_N4), (ContourKind::Hyperbola, INT_HYP_N4)] {
        let r = talbot_interval(&mut f, &[1.0], &Options { contour, n: Some(4), ..opts() }).unwrap();
        near(r.values[0].re, v[0], 1e-8, "n = 4");
        near(r.errors[0], v[1], 1e-4, "n = 4, estimate");
        assert_eq!(r.evaluations, 5 + 6 + 7);
    }
    // n = 8 and 6 agree by accident: the estimate comes from n = 7
    let pair = [c64(-0.1, 3.0), c64(-0.1, -3.0)];
    let o = Options { singularities: &pair, n: Some(8), ..Options::default() };
    let r = talbot_interval(&mut |s| ((s - pair[0]) * (s - pair[1])).recip(), &[INT_ACCIDENT_T_V_E[0]], &o).unwrap();
    near(r.values[0].re, INT_ACCIDENT_T_V_E[1], 1e-6, "accident");
    near(r.errors[0], INT_ACCIDENT_T_V_E[2], 1e-5, "accident, estimate");
    let o = Options { n: Some(8), window: Some(2.0), ..opts() };
    let r = talbot_interval(&mut f, &[1.0, 2.0, 4.0], &o).unwrap();
    for j in 0..3 {
        nearc(r.values[j], INT_HYP_W2[j], 1e-8, "two windows");
    }
    assert_eq!(r.evaluations, 2 * (9 + 7 + 8));
    // a pair off the axis moves the contour and opens the sector
    let pair = [c64(-0.5, 1.0), c64(-0.5, -1.0)];
    let o = Options { n: Some(12), singularities: &pair, ..opts() };
    let mut p = |s: C64| ((s + c64(0.5, 0.0)) * (s + c64(0.5, 0.0)) + C64::ONE).recip();
    let r = talbot_interval(&mut p, &[1.0, 2.0, 4.0], &o).unwrap();
    for j in 0..3 {
        nearc(r.values[j], INT_HYP_SECTOR[j], 1e-8, "sector");
    }
}

#[test]
fn euler_values() {
    for (a, b) in euler_weights(5).unwrap().iter().zip(&EULER_W5) {
        assert_eq!(a, b);
    }
    let o = Options { n: Some(6), ..opts() };
    let r = euler(&mut f, &[T], &o).unwrap();
    nearc(r.values[0], EULER[0], 1e-12, "euler");
    near(r.errors[0], EULER[1].0, 1e-9, "estimate");
    assert_eq!((r.status[0], r.evaluations), (Status::Unverified, 13 + 9 + 5));
    let r = euler(&mut g, &[T], &Options { real: false, ..o }).unwrap();
    nearc(r.values[0], EULER[2], 1e-12, "euler, complex f");
    near(r.errors[0], EULER[3].0, 1e-9, "estimate");
    assert_eq!(r.evaluations, 25 + 17 + 9);
    // an essential singularity: |F| still rises at the last nodes
    let r = euler(&mut |s| (-s.recip()).exp() / s, &[80.0], &Options { n: Some(6), abscissa: Some(0.0), ..opts() }).unwrap();
    nearc(r.values[0], EULER_RISING[0], 1e-11, "euler, terms that rise");
    near(r.errors[0], EULER_RISING[1].0, 1e-9, "estimate");
}

#[test]
fn dehoog_values() {
    // disc = tolerance/10 = 1e-5
    let o = Options { n: Some(3), abs_tol: 1e-4, ..opts() };
    let r = dehoog(&mut erfc, &[1.0, 2.0], &o).unwrap();
    nearc(r.values[0], DEHOOG[0], 1e-12, "de Hoog");
    nearc(r.values[1], DEHOOG[2], 1e-12, "de Hoog");
    near(r.errors[0], DEHOOG[1].0, 1e-9, "estimate");
    near(r.errors[1], DEHOOG[3].0, 1e-9, "estimate");
    assert_eq!(r.evaluations, 14);
    let mut h = |s: C64| erfc(s) * c64(1.0, 2.0) + (-(s + c64(1.0, 1.0)).sqrt()).exp() / (s + C64::ONE);
    let r = dehoog(&mut h, &[1.0], &Options { real: false, ..o }).unwrap();
    nearc(r.values[0], DEHOOG_C[0], 1e-12, "de Hoog, complex f");
    near(r.errors[0], DEHOOG_C[1].0, 1e-9, "estimate, complex f");
    assert_eq!(r.evaluations, 26);
    let r = dehoog(&mut erfc, &[0.2, 2.0], &Options { window: Some(12.0), n: Some(4), abscissa: Some(0.0), singularities: &[C64::ZERO], ..o }).unwrap();
    nearc(r.values[0], DEHOOG_SHORT[0], 1e-11, "de Hoog, early time");
    near(r.errors[0], DEHOOG_SHORT[1].0, 1e-9, "shorter fractions");
    // f = t^3 grows: the aliases f(t + 2T), ...
    let zero = [C64::ZERO];
    let grows = Options { singularities: &zero, abscissa: None, n: Some(8), abs_tol: 1e-3, ..o };
    let r = dehoog(&mut |s| C64::from(6.0) / (s * s * s * s), &[1.0], &grows).unwrap();
    nearc(r.values[0], DEHOOG_GROWS[0], 1e-9, "de Hoog, t^3");
    near(r.errors[0], DEHOOG_GROWS[1].0, 1e-6, "estimate, t^3");
    assert_eq!(r.status[0], Status::ToleranceNotMet);
    // windows of ratio 10: two of them
    let r = dehoog(&mut erfc, &[1.0, 11.0], &o).unwrap();
    assert_eq!(r.evaluations, 28);
    let r = dehoog(&mut erfc, &[1.0, 11.0], &Options { window: Some(12.0), ..o }).unwrap();
    assert_eq!(r.evaluations, 14);
    // default order, erfc(1/2)
    let r = dehoog(&mut erfc, &[1.0], &Options { abs_tol: 1e-9, ..opts() }).unwrap();
    near(r.values[0].re, ERFC, 3e-9, "erfc(1/2)");
    let true_error = (r.values[0].re - ERFC).abs();
    assert!(r.errors[0] < 1e-9 && r.errors[0] * 20.0 > true_error && r.status[0] == Status::Unverified);
    assert_eq!(r.evaluations, 82);
}

#[test]
fn gaver_values() {
    assert_eq!(stehfest_coefficients(2).unwrap(), STEHFEST_2);
    assert_eq!(stehfest_coefficients(6).unwrap(), STEHFEST_6);
    assert_eq!(stehfest_coefficients(14).unwrap(), STEHFEST_14);
    assert_eq!(*stehfest_coefficients(30).unwrap().last().unwrap(), STEHFEST_30_LAST);
    let seq: Vec<Dd> = (1..=6)
        .map(|k| {
            let k = k as f64;
            Dd::new(k * k + 3.0) / Dd::new(2.0 * k * k + k + 1.0) + Dd::new(0.5f64.powf(k))
        })
        .collect();
    for (n, k) in [(5, 0), (6, 1), (4, 2)] {
        near(wynn_rho(&seq[..n]).unwrap().0.to_f64(), RHO_5_6_4[k], 1e-15, "rho");
    }
    // the second value: the entry of the last even column but one
    assert_eq!(wynn_rho(&seq[..2]).unwrap(), (seq[1], seq[0]));
    assert_eq!(wynn_rho(&seq[..3]).unwrap().1, seq[2]);
    let mut e = |s: Dd| (-s.sqrt()).exp() / s;
    let o = Options { abs_tol: 0.02, ..opts() };
    for (acc, v, err) in [(Acceleration::Salzer, STEHFEST, STEHFEST_ERR), (Acceleration::WynnRho, GAVER_RHO, GAVER_RHO_ERR)] {
        for (k, n) in [4usize, 6, 8].into_iter().enumerate() {
            let r = stehfest_dd(&mut e, &[T], acc, &Options { n: Some(n), ..o }).unwrap();
            near(r.inversion.values[0].re, v[k], 2e-15, "Gaver");
            assert_eq!((r.terms[0], r.inversion.evaluations), (n, n));
            near(r.inversion.errors[0], err[k], 1e-12, "Gaver, estimate");
            assert_eq!(r.digits[0], (-(err[k] / v[k]).log10()).min(0.45 * n as f64) as u32);
            let mut d = |s: f64| (-s.sqrt()).exp() / s;
            let r = stehfest(&mut d, &[T], acc, &Options { n: Some(n), ..o }).unwrap();
            near(r.inversion.values[0].re, v[k], 1e-11, "Gaver, double");
        }
    }
    // two N agree by accident: the estimate comes from the differences before
    for (k, n) in [(0, 6), (3, 8)] {
        let [t, v, e] = [GAVER_ACCIDENTS[k], GAVER_ACCIDENTS[k + 1], GAVER_ACCIDENTS[k + 2]];
        let zero = Options { n: Some(n), abscissa: Some(0.0), ..o };
        let r = stehfest_dd(&mut |s| (-(s + s).sqrt()).exp(), &[t], Acceleration::Salzer, &zero).unwrap();
        near(r.inversion.values[0].re, v, 1e-14, "accident");
        near(r.inversion.errors[0], e, 1e-11, "accident, estimate");
    }
    // where each of the five differences alone gives the estimate, N = 14
    for x in GAVER_FACTORS.chunks(4) {
        let zero = Options { n: Some(14), abscissa: Some(0.0), ..o };
        let mut f = |s: Dd| match x[0] as usize {
            0 => (-(s + s).sqrt()).exp(),
            1 => Dd::ONE / (s + Dd::ONE),
            _ => Dd::ONE / (s * s + Dd::ONE),
        };
        let r = stehfest_dd(&mut f, &[x[1]], Acceleration::Salzer, &zero).unwrap();
        near(r.inversion.values[0].re, x[2], 1e-13, "factors");
        near(r.inversion.errors[0] * 1e3, x[3] * 1e3, 1e-10, "factors, estimate");
    }
    // f = 1 is exact for every N: the estimate is the limit of 0.45 N digits
    let r = stehfest_dd(&mut |s| Dd::ONE / s, &[2.0], Acceleration::Salzer, &Options { n: Some(8), abscissa: Some(0.0), ..o }).unwrap();
    near(r.inversion.values[0].re, 1.0, 1e-15, "f = 1");
    near(r.inversion.errors[0], DIGIT_LIMIT_8[0], 1e-12, "digit limit");
    assert_eq!(r.digits[0], 3);
    // the digits never exceed the true ones by more than one
    let truth = [0.8230632737581215, ERFC, 0.6170750774519738]; // erfc(1/(2 sqrt t)), t = 10, 1, 2 (mpmath)
    for acc in [Acceleration::Salzer, Acceleration::WynnRho] {
        let r = stehfest(&mut |s| (-s.sqrt()).exp() / s, &[10.0, 1.0, 2.0], acc, &Options { abs_tol: 1e-4, abscissa: Some(0.0), ..opts() }).unwrap();
        for k in 0..3 {
            let d = -((r.inversion.values[k].re - truth[k]).abs() / truth[k]).log10();
            assert!((3..=8).contains(&r.digits[k]) && d > r.digits[k] as f64 - 1.0, "{} {d}", r.digits[k]);
            assert_eq!(r.inversion.status[k], Status::Unverified);
        }
        let r = stehfest_dd(&mut e, &[10.0, 1.0, 2.0], acc, &Options { abs_tol: 1e-8, abscissa: Some(0.0), ..opts() }).unwrap();
        for k in 0..3 {
            near(r.inversion.values[k].re, truth[k], 1e-8, "dd");
            assert!(r.digits[k] >= 7 && r.digits[k] <= 12);
        }
    }
}

#[test]
fn weeks_values() {
    let o = Options { n: Some(4), ..opts() };
    let r = weeks_expand(&mut f, 0.75, 1.25, &o).unwrap();
    let c = weeks_expand(&mut g, 0.75, 1.25, &Options { real: false, ..o }).unwrap();
    for (w, a, t, v, n) in [(&r, WEEKS_R, WEEKS_R_TAIL_ROUND, WEEKS_R_F, 4), (&c, WEEKS_C, WEEKS_C_TAIL_ROUND, WEEKS_C_F, 8)] {
        assert_eq!((w.sigma, w.b, w.evaluations, w.coefficients.len()), (0.75, 1.25, n, 4));
        for k in 0..4 {
            nearc(w.coefficients[k], a[k], 1e-13, "a_n");
        }
        near(w.tail, t[0], 1e-12, "tail");
        near(w.rounding / 1e-15, t[1] / 1e-15, 1e-12, "rounding");
        let (x, e) = w.eval(T);
        nearc(x, v[0], 1e-13, "sum");
        near(e, v[1].0, 1e-9, "estimate");
        let r = w.inversion(&[T], &Options { abs_tol: 0.01, ..opts() }).unwrap();
        assert_eq!((r.values[0], r.errors[0], r.evaluations), (x, e, 0));
        assert_eq!(r.status[0], if n == 4 { Status::Unverified } else { Status::ToleranceNotMet });
    }
    // a listed singularity high up makes the tail longer, though this F has nothing there
    let far = [c64(-1.0, 0.0), c64(-0.1, 8.0)];
    let w = weeks_expand(&mut f, 0.75, 1.25, &Options { singularities: &far, ..o }).unwrap();
    near(w.eval(T).1, WEEKS_R_LISTED[0], 1e-9, "estimate, listed");
    // Weideman, Fornberg (7): sin t with sigma = b = 1/2 has a_n = 2^(-(n+1)/2) cos(pi (n+1)/4)
    let w = weeks_expand(&mut |s| (s * s + C64::ONE).recip(), 0.5, 0.5, &Options { n: Some(64), abscissa: Some(0.0), ..Options::default() }).unwrap();
    for n in 0..64 {
        let m = (n + 1) as f64;
        let a = 0.5f64.powf(m / 2.0) * (std::f64::consts::FRAC_PI_4 * m).cos();
        assert!((w.coefficients[n] - C64::from(a)).abs() < 1e-15);
    }
    // the search: t sin(t)/2 up to t = 10
    let o = Options { abscissa: Some(0.0), abs_tol: 1e-6, ..Options::default() };
    let w = weeks_search(&mut |s| s / ((s * s + C64::ONE) * (s * s + C64::ONE)), 10.0, &o).unwrap();
    let (x, e) = w.eval(10.0);
    assert!((x.re - TSIN_10).abs() <= e.max(1e-14) && e < 1e-8, "{x:?} {e}");
    assert_eq!(w.coefficients.len(), 32);
    assert!((60 * 32..160 * 32).contains(&w.evaluations));
}

#[test]
fn forward_values() {
    let o = Options { rel_tol: 1e-10, abs_tol: 0.0, ..Options::default() };
    // t^(-1/2), e^((-1/2 + i) t), t^3 e^(-t)
    let mut sqrt = |t: f64| C64::from(1.0 / t.sqrt());
    let wave = |t: f64| c64(-0.5 * t, t).exp();
    let mut cube = |t: f64| C64::from(t * t * t * (-t).exp());
    let r = forward(&mut sqrt, &[c64(1.0, 2.0)], &o).unwrap();
    nearc(r.values[0], FWD[0], 1e-10, "t^(-1/2)");
    assert!(r.errors[0] < 1.3e-10 && r.errors[0] > 1e-16 && r.status[0] == Status::Unverified);
    let mut calls = 0;
    let r = forward(&mut |t| { calls += 1; wave(t) }, &[c64(1.0, 2.0)], &o).unwrap();
    nearc(r.values[0], FWD[1], 1e-10, "wave");
    assert_eq!(r.evaluations, calls);
    // left of 0, with the abscissa given
    let r = forward(&mut cube, &[c64(0.5, 0.25), c64(0.5, 0.25)], &Options { abscissa: Some(-1.0), ..o }).unwrap();
    nearc(r.values[1], FWD[2], 1e-10, "t^3 e^-t");
    let r = forward(&mut cube, &[c64(-0.5, 0.25)], &Options { abscissa: Some(-1.0), ..o }).unwrap();
    nearc(r.values[0], FWD[3], 1e-10, "t^3 e^-t, Re s < 0");
    // steps 1, 1/2, 1/4 only: the rule itself, and its estimate
    let r = forward(&mut |t| c64(-0.5 * t, 3.0 * t).exp(), &[c64(1.0, 2.0)], &Options { n: Some(2), abscissa: Some(0.25), ..o }).unwrap();
    nearc(r.values[0], FWD_COARSE[0], 1e-13, "coarse rule");
    near(r.errors[0], FWD_COARSE[1].0, 1e-12, "coarse rule, estimate");
    let r = forward(&mut |t| C64::from(t.powf(-0.98)), &[C64::ONE], &Options { n: Some(2), ..o }).unwrap();
    nearc(r.values[0], FWD_CUT[0], 1e-12, "t^(-0.98)");
    near(r.errors[0], FWD_CUT[1].0, 1e-9, "cut end, estimate");
    let r = forward(&mut sqrt, &[c64(1.0, 9.0)], &Options { n: Some(2), ..o }).unwrap();
    assert_eq!(r.status[0], Status::ToleranceNotMet);
}

#[test]
fn sample_values() {
    let t = [0.5, 1.0, 1.0, 3.0];
    let v = [c64(1.0, -1.0), c64(2.0, 0.0), c64(-1.0, 1.0), c64(0.5, 2.0)];
    let s = [c64(0.2, 0.1), c64(3.0, -4.0), c64(-2.5, 3.0), c64(1.0, 0.5), c64(-0.5, 0.5)];
    let tails = [Tail::None, Tail::None, Tail::None, Tail::Constant, Tail::Exponential(2.0)];
    for k in 0..5 {
        let r = forward_samples(&t, &v, tails[k], &s[k..k + 1], &Options::default()).unwrap();
        nearc(r.values[0], SAMPLES[k], 1e-14, "samples");
        assert!(r.errors[0] > 1e-17 * r.values[0].abs() && r.errors[0] < 1e-13 * r.values[0].abs().max(1.0));
        assert_eq!((r.status[0], r.evaluations), (Status::Converged, 0));
    }
}

#[test]
fn rational_values() {
    let r = |x: f64| C64::from(x);
    // (s^2 + 2s + 3) / (2 (s+1)^3 (s+1/2) (s^2+4))
    let num = [r(3.0), r(2.0), r(1.0)];
    let poles = [(r(-1.0), 3), (r(-0.5), 1), (c64(0.0, 2.0), 1), (c64(0.0, -2.0), 1)];
    let a = Rational::from_poles(&num, r(2.0), &poles).unwrap();
    let mut den = vec![r(2.0)];
    for (p, m) in poles {
        for _ in 0..m {
            den.push(C64::ZERO);
            for k in (0..den.len()).rev() {
                den[k] = if k > 0 { den[k - 1] } else { C64::ZERO } - den[k] * p;
            }
        }
    }
    let b = Rational::from_coefficients(&num, &den).unwrap();
    for x in [&a, &b] {
        let mut k = 0;
        for (p, m) in poles {
            let q = x.poles.iter().find(|q| (q.location - p).abs() < 1e-14).expect("pole");
            assert_eq!((q.multiplicity, q.coefficients.len()), (m, m));
            for c in &q.coefficients {
                nearc(*c, RAT1_A[k], 1e-14, "A_ij");
                k += 1;
            }
        }
        let (v, e) = x.eval(T);
        nearc(v, RAT1_F[0], 1e-15, "f");
        assert!(e >= f64::EPSILON * v.abs() && e < 1e-15);
        assert!(x.impulses.is_empty() && !x.clustered);
        let s = c64(0.7, 1.3);
        let q = |c: &[C64]| c.iter().rev().fold(C64::ZERO, |acc, &a| acc * s + a);
        let want = q(&num) / q(&den);
        nearc(x.transform(s), (want.re, want.im), 1e-14, "F");
        let i = x.inversion(&[2.0 + T, 1.0, 2.0], &Options { delay: 2.0, ..Options::default() }).unwrap();
        nearc(i.values[0], RAT1_F[0], 1e-15, "delay");
        assert_eq!((i.values[1], i.status[1], i.status[2]), (C64::ZERO, Status::Converged, Status::AtJump));
        assert_eq!((i.status[0], i.errors[0]), (Status::Converged, e));
    }
    // a polynomial part and a complex leading coefficient
    let a = Rational::from_poles(&[c64(1.0, 2.0), C64::ZERO, C64::ZERO, C64::ZERO, r(1.0)], c64(1.0, 1.0), &[(C64::I, 2), (r(-3.0), 1)]).unwrap();
    for (c, v) in a.poles[0].coefficients.iter().chain(&a.poles[1].coefficients).zip(&RAT2_A) {
        nearc(*c, *v, 1e-15, "A_ij");
    }
    assert_eq!(a.impulses.len(), 2);
    for (c, v) in a.impulses.iter().zip(&RAT2_IMPULSES) {
        nearc(*c, *v, 1e-15, "impulse");
    }
    nearc(a.eval(T).0, RAT2_F[0], 1e-15, "f");
    let s = c64(0.3, 0.4);
    let s2 = s * s;
    let want = (c64(1.0, 2.0) + s2 * s2) / (c64(1.0, 1.0) * (s - C64::I) * (s - C64::I) * (s + r(3.0)));
    nearc(a.transform(s), (want.re, want.im), 1e-14, "F with impulses");
    // poles 1 and 1 + 2^-30: nine digits cancel
    let p = 1.0 + 0.5f64.powi(30);
    let a = Rational::from_poles(&[r(1.0)], r(1.0), &[(r(1.0), 1), (r(p), 1)]).unwrap();
    let (v, e) = a.eval(2.0);
    near(v.re, RAT_CLOSE[0], 1e-15, "close poles");
    assert!(a.clustered && e < 1e-13);
}

#[test]
fn doubles_of_doubles() {
    let third = Dd::ONE / Dd::new(3.0);
    let x = Dd::new(7.0) / Dd::new(3.0);
    let (s, c) = x.sin_cos();
    let e = (Dd::new(-200.0) / Dd::new(3.0)).exp();
    for (a, b) in [(third.exp(), DD_EXP), (s, DD_SIN), (c, DD_COS), (x.sqrt(), DD_SQRT), (e, DD_EXP_BIG)] {
        assert_eq!(a.hi, b[0]);
        assert!((a.lo - b[1]).abs() < 1e-29 * a.hi.abs(), "{a:?} {b:?}");
    }
    let z = Cdd { re: x, im: third };
    let one = z * (Cdd::ONE / z);
    assert!((one - Cdd::ONE).abs() < 1e-30);
    let w = Cdd { re: third, im: x }.exp();
    assert!((w - Cdd { re: third.exp() * c, im: third.exp() * s }).abs() < 1e-30);
    assert_eq!(Dd::from_i128(-(1 << 70) - 1), Dd { hi: -(2f64.powi(70)), lo: -1.0 });
    // sin(pi/3 + 2 pi k/4) in all quadrants: sin^2 + cos^2 and the constants
    assert_eq!((PI - PI_2 - PI_2, (LN2.exp() - Dd::new(2.0)).abs().hi < 1e-31), (Dd::ZERO, true));
    for k in 0..4 {
        let (s, c) = (PI / Dd::new(6.0) + PI_2 * Dd::new(k as f64)).sin_cos();
        let half = [s, -c, -s, c][k];
        assert!((half - Dd::new(0.5)).abs().hi < 1e-30, "{k}");
    }
    // complex doubles
    let z = c64(1.0, 2.0);
    let got = [c64(0.5, -2.0).exp(), c64(-3.0, -4.0).ln(), c64(-3.0, -4.0).sqrt(), z / c64(-3.0, 4.0), z / c64(5.0, -4.0), c64(-3.0, 4.0).recip()];
    for (a, b) in got.iter().zip(&C64_FUNCS) {
        nearc(*a, *b, 1e-15, "C64");
    }
}

#[test]
fn automatic() {
    let o = Options { singularities: &[C64::ZERO], ..Options::default() };
    // erfc(1/2); talbot, talbot_interval, euler choose their orders
    for (k, r) in [
        invert(&mut erfc, &[1.0], &o).unwrap(),
        talbot(&mut erfc, &[1.0], &o).unwrap(),
        talbot(&mut erfc, &[1.0], &Options { contour: ContourKind::FixedTalbot, ..o }).unwrap(),
        talbot_interval(&mut erfc, &[1.0], &o).unwrap(),
        talbot_interval(&mut erfc, &[1.0], &Options { contour: ContourKind::Parabola, ..o }).unwrap(),
        euler(&mut erfc, &[1.0], &o).unwrap(),
    ]
    .into_iter()
    .enumerate()
    {
        assert!((r.values[0].re - ERFC).abs() < 1e-8 && r.errors[0] <= 1e-8 && r.values[0].im == 0.0);
        assert_eq!(r.status[0], if k < 5 { Status::Converged } else { Status::Unverified });
        assert!(r.evaluations < 200);
    }
    let r = invert_real_axis(&mut |s| (-s.sqrt()).exp() / s, &[1.0], &Options { abs_tol: 1e-4, ..o }).unwrap();
    near(r.values[0].re, ERFC, 1e-5, "real axis");
    assert_eq!((r.status[0], r.evaluations), (Status::Unverified, 36));
    assert!(r.errors[0] < 1e-4);
    // the same without the list: not verified
    let r = invert(&mut erfc, &[1.0], &Options::default()).unwrap();
    assert_eq!(r.status[0], Status::Unverified);
    // J_0(10) and t sin(t)/2 at t = 100, poles listed or not
    let pair = [C64::I, -C64::I];
    for list in [&pair[..], &[]] {
        let o = Options { singularities: list, abscissa: Some(0.0), ..Options::default() };
        let r = invert(&mut |s| ((s + C64::I).sqrt() * (s - C64::I).sqrt()).recip(), &[10.0], &o).unwrap();
        near(r.values[0].re, J0_10, 1e-7, "J0");
        let r = invert(&mut |s| (s * s + C64::ONE).recip(), &[100.0], &o).unwrap();
        near(r.values[0].re, SIN_100, 1e-8, "sin 100");
        assert_eq!(r.status[0], Status::SingleMethod);
    }
    // limits: (2 + 3 s)/(s (1 + s)) has f = 2 + e^(-t)
    let mut h = |s: C64| (c64(2.0, 0.0) + s.scale(3.0)) / (s * (s + C64::ONE));
    let l = final_value(&mut h, 1.0, &o).unwrap();
    assert!((l.value - c64(2.0, 0.0)).abs() <= 2e-8 && l.error <= 1.6e-7 && l.status == Status::Unverified);
    assert!((5..=40).contains(&l.evaluations));
    let (up, down) = (initial_value(&mut h, 1.0, &o).unwrap().evaluations, l.evaluations);
    assert!(up <= 12 && down <= 12, "slow extrapolation: {up} {down}");
    let l = initial_value(&mut h, 1.0, &o).unwrap();
    assert!((l.value - c64(3.0, 0.0)).abs() <= 3e-8 && l.error <= 1.6e-7 && l.status == Status::Unverified);
    assert_eq!(initial_value(&mut h, 1.0, &Options { delay: 1.0, ..o }).unwrap().value, C64::ZERO);
    // few points: value, estimate and calls themselves; the listed -1 moves the start to 1/2 and to 2
    let list = [C64::ZERO, c64(-1.0, 0.0)];
    let o = Options { singularities: &list, abs_tol: 1e-3, rel_tol: 0.0, ..Options::default() };
    let mut root = |s: C64| (s * (C64::ONE + s.sqrt())).recip();
    let mut rising = |s: C64| (C64::ONE + s.scale(0.1) + s * s.scale(3.0) / (C64::ONE + s)) / s;
    let mut mixed = |s: C64| (C64::ONE + s + s.sqrt().scale(1e-5)) / s;
    for (l, want) in [
        (final_value(&mut h, 1.0, &o), LIMIT_FINAL),
        (initial_value(&mut h, 1.0, &o), LIMIT_INITIAL),
        (final_value(&mut root, 1.0, &Options { abs_tol: 1e-5, ..o }), LIMIT_ROOT),
        (final_value(&mut rising, 1.0, &o), LIMIT_RISING),
        (final_value(&mut mixed, 1.0, &Options { abs_tol: 1e-4, ..o }), LIMIT_MIXED),
    ] {
        let l = l.unwrap();
        near(l.value.re, want[0], 1e-14, "limit");
        near(l.error * 1e4, want[1] * 1e4, 1e-7, "limit, estimate");
        assert_eq!((l.evaluations, l.status, l.value.im), (want[2] as usize, Status::Unverified, 0.0));
    }
}

#[test]
fn long_series() {
    // where the long series of `invert` still moves, its own error is the estimate
    let o = Options { abs_tol: 1e-5, rel_tol: 0.0, ..Options::default() };
    let mut stair = |s: C64| (-s).exp() / (s * (C64::ONE - (-s).exp()));
    for (t, e) in [2.3, 2.7, 2.4].into_iter().zip(LONG_ERR_STAIR) {
        let r = invert(&mut stair, &[t], &o).unwrap();
        near(r.errors[0], e, 1e-7, "error of the long series");
        assert_eq!(r.status[0], Status::ToleranceNotMet);
    }
    let mut sin = |s: C64| (s * s + C64::ONE).recip();
    near(invert(&mut sin, &[600.0], &o).unwrap().errors[0], LONG_SIN_600_ERR_100[0], 1e-5, "the first sum");
    // and where only the long series sees f, its value and its error: aliases and rounding
    let r = invert(&mut sin, &[100.0], &o).unwrap();
    assert!((r.values[0].re - LONG_SIN_600_ERR_100[1]).abs() < 1e-11 && r.status[0] == Status::SingleMethod);
    near(r.errors[0] * 1e10, LONG_SIN_600_ERR_100[2] * 1e10, 1e-3, "aliases, rounding");
    // N = 12, 16, 20 by symmetry, M = 9, 11, 13, 15, the long series, 40 heights above it
    let r = invert(&mut |s| s.recip(), &[1.0], &Options::default()).unwrap();
    assert_eq!((r.status[0], r.evaluations), (Status::Unverified, (12 + 16 + 20) / 2 + 19 + 23 + 27 + 31 + 269 + 40));
}

#[test]
fn disagreement() {
    // 1 + J0(2 sqrt(24 t)): Salzer and Wynn rho differ by far more than both estimates, so their difference is the error
    let mut f = |s: f64| (1.0 + (-24.0 / s).exp()) / s;
    let t = [1.53];
    let o = Options { singularities: &[C64::ZERO], abs_tol: 1e-4, rel_tol: 1e-4, ..Options::default() };
    let a = stehfest(&mut f, &t, Acceleration::Salzer, &o).unwrap().inversion;
    let b = stehfest(&mut f, &t, Acceleration::WynnRho, &o).unwrap().inversion;
    let r = invert_real_axis(&mut f, &t, &o).unwrap();
    assert_eq!((r.status[0], r.errors[0]), (Status::MethodsDisagree, (a.values[0] - b.values[0]).abs()));
    assert!((r.values[0].re - 1.0).abs() < r.errors[0] && r.errors[0] > 10.0 * (a.errors[0] + b.errors[0]));
}

#[test]
fn rounding_in_estimates() {
    // int e^(-t) (1 - t) dt = 0 with int e^(-t) |1 - t| dt = 2/e: all rules agree, and 8 eps 2/e at least is rounding
    let o = Options { n: Some(5), abs_tol: 0.0, rel_tol: 0.0, ..Options::default() };
    let r = forward(&mut |t| C64::from(1.0 - t), &[C64::ONE], &o).unwrap();
    assert!(r.values[0].abs() <= r.errors[0] && r.errors[0] >= 8.0 * f64::EPSILON * 0.7357588823428847 && r.errors[0] < 1e-14);
    // poles that are nearly equal: the computed roots do not give the denominator exactly, and that error is far above eps f
    for ((g, k, m), [hi, lo]) in [((5, 4, 4), MANY_POLES_0), ((5, 5, 4), MANY_POLES_1), ((5, 6, 4), MANY_POLES_2), ((5, 9, 3), MANY_POLES_3)] {
        let mut den = vec![1.0];
        for j in 0..g {
            for _ in 0..m {
                den.push(0.0);
                for i in (0..den.len()).rev() {
                    den[i] = if i > 0 { den[i - 1] } else { 0.0 } + den[i] * (1.0 + 0.5f64.powi(k) * j as f64);
                }
            }
        }
        let den: Vec<C64> = den.into_iter().map(C64::from).collect();
        let (v, e) = Rational::from_coefficients(&[C64::ONE], &den).unwrap().eval(10.0);
        let error = ((v.re - hi) - lo).abs();
        assert!(error > 5.0 * f64::EPSILON * hi && error <= e && e < 1e-14 * hi, "{error:e} {e:e}");
    }
}
