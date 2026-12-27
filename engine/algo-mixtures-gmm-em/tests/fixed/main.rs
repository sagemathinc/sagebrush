//! Fixed numbers for every public function and every output field. The values in values.rs come from tools/fixed.py: an independent
//! calculation with 50 digits (mpmath) from the formulas of SPEC.md. This file does not use the checker in check/.
use gmm_em::*;

mod values;
use values::*;

pub struct Want {
    weights: &'static [f64],
    means: &'static [f64],
    cov: &'static [f64],
    factors: &'static [f64],
    history: &'static [f64],
    lower_bound: f64,
    final_bound: f64,
    total_weight: f64,
    n_iter: u32,
    converged: bool,
    labels: &'static [usize],
    log_prob: &'static [f64],
    resp: &'static [f64],
    n_parameters: u64,
    aic: f64,
    bic: f64,
}

const KINDS: [Kind; 4] = [Kind::Full, Kind::Tied, Kind::Diag, Kind::Spherical];

/// Relative error 1e-12, or 1e-14 of the largest number in the same field.
#[track_caller]
fn near(what: &str, got: &[f64], want: &[f64]) {
    assert_eq!(got.len(), want.len(), "{what}");
    let top = want.iter().fold(0.0f64, |t, v| t.max(v.abs()));
    for (i, (g, w)) in got.iter().zip(want).enumerate() {
        assert!(g == w || (g - w).abs() <= 1e-12 * w.abs() + 1e-14 * top, "{what}[{i}]: {g}, not {w}");
    }
}

#[track_caller]
fn check_model(m: &Model, x: &[f64], total: f64, want: &Want) {
    near("weights", m.weights(), want.weights);
    near("means", m.means(), want.means);
    near("covariances", m.covariances(), want.cov);
    near("precision factors", m.precision_factors(), want.factors);
    let data = Data::new(x, want.labels.len(), m.dim()).unwrap();
    near("score_samples", &m.score_samples(&data, &mut || false).unwrap(), want.log_prob);
    let p = m.posterior(&data, &mut || false).unwrap();
    near("log_prob", &p.log_prob, want.log_prob);
    near("resp", &p.resp, want.resp);
    assert_eq!(p.labels, want.labels);
    assert_eq!(m.n_parameters(), want.n_parameters);
    near("aic, bic", &[m.aic(total), m.bic(total, want.total_weight)], &[want.aic, want.bic]);
}

#[track_caller]
fn check_fit(f: &Fit, x: &[f64], want: &Want) {
    assert_eq!((f.n_iter, f.converged, &f.labels[..]), (want.n_iter, want.converged, want.labels));
    near("history", &f.history, want.history);
    near("bounds", &[f.final_bound, f.total_weight], &[want.final_bound, want.total_weight]);
    near("lower_bound", &[f.lower_bound], &[want.lower_bound]);
    check_model(&f.model, x, f.final_bound * f.total_weight, want);
}

fn from_resp(r: &[f64]) -> Init<'_> {
    Init { resp: Some(r), ..Init::default() }
}

/// Sample weights, reg, mass_floor and max_iter all differ from their defaults.
#[test]
fn weighted_fits() {
    let data = Data::new(X3, 11, 3).unwrap();
    for (kind, want) in KINDS.into_iter().zip([WEIGHTED_FULL, WEIGHTED_TIED, WEIGHTED_DIAG, WEIGHTED_SPHERICAL]) {
        let o = Options { kind, reg: 0.0625, tol: 0.0, max_iter: 3, mass_floor: 0.5, sample_weight: Some(W), ..Options::default() };
        check_fit(&fit(&data, 2, &from_resp(R), &o, &mut || false).unwrap(), X3, &want);
    }
}

/// A start from parameters, default options but for `tol`; the loop stops by itself.
#[test]
fn fits_that_stop() {
    let data = Data::new(X3, 11, 3).unwrap();
    for (kind, prec, want) in [
        (Kind::Full, PREC_FULL, STOPPED_FULL),
        (Kind::Tied, PREC_TIED, STOPPED_TIED),
        (Kind::Diag, PREC_DIAG, STOPPED_DIAG),
        (Kind::Spherical, PREC_SPHERICAL, STOPPED_SPHERICAL),
    ] {
        let init = Init { weights: Some(PI), means: Some(MU), precisions: Some(prec), ..Init::default() };
        let f = fit(&data, 2, &init, &Options { kind, tol: 0.01, ..Options::default() }, &mut || false).unwrap();
        assert!(f.converged);
        check_fit(&f, X3, &want);
    }
}

#[test]
fn starts() {
    // Given weights and means beside R.
    let data = Data::new(X3, 11, 3).unwrap();
    let o = Options { max_iter: 0, ..Options::default() };
    let init = Init { resp: Some(R), weights: Some(PI), means: Some(MU), precisions: None, ..Init::default() };
    check_fit(&fit(&data, 2, &init, &o, &mut || false).unwrap(), X3, &REPLACED);
    // A component without mass: allowed with the default floor, an error without it.
    let data = Data::new(X1, 4, 1).unwrap();
    let r = [1.0, 0.0, 1.0, 0.0, 1.0, 0.0, 1.0, 0.0];
    let o = Options { reg: 0.25, max_iter: 0, ..Options::default() };
    check_fit(&fit(&data, 2, &from_resp(&r), &o, &mut || false).unwrap(), X1, &NO_MASS);
    assert_eq!(fit(&data, 2, &from_resp(&r), &Options { mass_floor: 0.0, ..o }, &mut || false), Err(Error::Empty { component: 1 }));
    // A variance that is rounding noise.
    let data = Data::new(NEAR, 2, 1).unwrap();
    let o = Options { kind: Kind::Diag, reg: 0.0, mass_floor: 0.0, max_iter: 0, strict_singular: false, ..Options::default() };
    check_fit(&fit(&data, 1, &from_resp(&[1.0, 1.0]), &o, &mut || false).unwrap(), NEAR, &LAX);
    let strict = Options { strict_singular: true, ..o };
    assert_eq!(fit(&data, 1, &from_resp(&[1.0, 1.0]), &strict, &mut || false), Err(Error::Singular { component: Some(0), pivot: 0 }));
}

#[test]
fn given_model() {
    let m = Model::new(Kind::Full, 3, 5, PI5, M5, P5, &mut || false).unwrap();
    assert_eq!((m.kind(), m.components(), m.dim()), (Kind::Full, 3, 5));
    let total = GIVEN_5.final_bound * GIVEN_5.total_weight;
    check_model(&m, Y5, total, &GIVEN_5);
    for (kind, prec, n) in [(Kind::Tied, PREC_TIED, 13), (Kind::Diag, PREC_DIAG, 13), (Kind::Spherical, PREC_SPHERICAL, 9)] {
        let m = Model::new(kind, 2, 3, PI, MU, prec, &mut || false).unwrap();
        assert_eq!((m.kind(), m.components(), m.dim(), m.n_parameters()), (kind, 2, 3, n));
        if kind != Kind::Tied {
            near("1/p", m.covariances(), &prec.iter().map(|p| 1.0 / p).collect::<Vec<_>>());
            near("sqrt p", m.precision_factors(), &prec.iter().map(|p| p.sqrt()).collect::<Vec<_>>());
        }
    }
}

#[test]
fn defaults_and_constants() {
    let o = Options::default();
    assert_eq!((o.kind, o.reg, o.tol, o.max_iter, o.mass_floor, o.strict_singular), (Kind::Full, 1e-6, 1e-3, 100, 10.0 / 2f64.powi(52), true));
    assert!(o.sample_weight.is_none());
    assert_eq!((MAX_ABS, MIN_VARIANCE, MASS_FLOOR), (1e140, 1e-280, 10.0 / 2f64.powi(52)));
    let i = Init::default();
    assert!(i.resp.is_none() && i.weights.is_none() && i.means.is_none() && i.precisions.is_none() && i.factors.is_none() && i.last.is_none());
}

/// Every kind of error, with its text; and `cancel` in each function that takes it.
#[test]
fn errors() {
    let data = Data::new(X1, 4, 1).unwrap();
    let r = [0.5; 8];
    let ask = |r: &[f64], o: &Options| fit(&data, 2, &from_resp(r), o, &mut || false).unwrap_err();
    let new = |w: &[f64], m: &[f64], p: &[f64]| Model::new(Kind::Tied, 1, 2, w, m, p, &mut || false).unwrap_err();
    let (zero, eye) = ([0.0; 2], [1.0, 0.0, 0.0, 1.0]);
    let far = Model::new(Kind::Diag, 1, 1, &[1.0], &[0.0], &[1e100], &mut || false).unwrap();
    let far_data = Data::new(&[0.0, 1e139], 2, 1).unwrap();
    assert_eq!(far.score_samples(&far_data, &mut || false).unwrap()[1], f64::NEG_INFINITY);
    for (e, want, text) in [
        (Data::new(X1, 3, 1).unwrap_err(), Error::Shape("x must have n * d entries"), "wrong size: x must have n * d entries"),
        (Data::new(&[0.0, f64::INFINITY], 2, 1).unwrap_err(), Error::NotFinite { what: "x", index: 1 }, "x[1] is not finite"),
        (new(&[1.0], &[0.0, -2e140], &eye), Error::OutOfRange { what: "means", index: 1 }, "means[1] is out of range"),
        (ask(&[0.5, 0.5, 1.5, -0.5, 0.5, 0.5, 0.5, 0.5], &Options::default()), Error::Negative { what: "responsibilities", index: 3 }, "responsibilities[3] is negative"),
        (new(&[0.5], &zero, &eye), Error::Sum { what: "weights", row: 0, sum: 0.5 }, "weights, row 0: the sum is 0.5"),
        (new(&[1.0], &zero, &[1.0, 0.0, 0.5, 1.0]), Error::Asymmetric { component: None, row: 1, col: 0 }, "the tied matrix: entries (1, 0) and (0, 1) differ"),
        (
            fit(&data, 1, &from_resp(&[1.0; 4]), &Options { reg: 0.0, sample_weight: Some(&[0.0, 1.0, 0.0, 0.0]), ..Options::default() }, &mut || false).unwrap_err(),
            Error::Singular { component: Some(0), pivot: 0 },
            "component 0: covariance not positive definite at coordinate 0; use fewer components, a larger reg, or scaled data",
        ),
        (ask(&[1.0, 0.0, 1.0, 0.0, 1.0, 0.0, 1.0, 0.0], &Options { mass_floor: 0.0, ..Options::default() }), Error::Empty { component: 1 }, "component 1 has no mass"),
        (far.posterior(&far_data, &mut || false).unwrap_err(), Error::FarPoint { row: 1 }, "point 1 is too far from every component"),
        (ask(&r, &Options { reg: -1.0, ..Options::default() }), Error::Option("reg must be in [0, 1e140]"), "bad option: reg must be in [0, 1e140]"),
        (fit(&data, 2, &from_resp(&r), &Options::default(), &mut || true).unwrap_err(), Error::Cancelled, "cancelled"),
    ] {
        assert_eq!(e, want);
        assert_eq!(e.to_string(), text);
    }
    let huge = Model::new(Kind::Full, 1 << 40, 1 << 40, &[1.0], &zero, &eye, &mut || false).unwrap_err();
    assert_eq!(huge, Error::TooLarge("n d, n K or K d^2"));
    assert_eq!(huge.to_string(), "too large: n d, n K or K d^2");
    assert_eq!(far.score_samples(&far_data, &mut || true), Err(Error::Cancelled));
    assert_eq!(far.posterior(&far_data, &mut || true), Err(Error::Cancelled));
    assert_eq!(Model::new(Kind::Full, 1, 2, &[1.0], &zero, &eye, &mut || true), Err(Error::Cancelled));
}

/// The covariance [[1, 1], [1, 1 + m 2^-52]] has the pivot m 2^-52, and the strict rule refuses up to 4 (d + 1) 2^-53 = 6 * 2^-52.
#[test]
fn threshold_of_the_pivot() {
    for (e, m, good) in [(3.28502173501527e-8, 6.0, false), (3.770978941088077e-8, 7.0, true)] {
        let x = [1.0, 1.0 + e, 1.0, 1.0 - e, -1.0, -1.0 + e, -1.0, -1.0 - e];
        let data = Data::new(&x, 4, 2).unwrap();
        let o = Options { reg: 0.0, mass_floor: 0.0, max_iter: 0, strict_singular: false, ..Options::default() };
        let f = fit(&data, 1, &from_resp(&[1.0; 4]), &o, &mut || false).unwrap();
        assert_eq!(f.model.covariances(), [1.0, 1.0, 1.0, 1.0 + m * f64::EPSILON]);
        let strict = fit(&data, 1, &from_resp(&[1.0; 4]), &Options { strict_singular: true, ..o }, &mut || false);
        assert_eq!(strict.err(), (!good).then_some(Error::Singular { component: Some(0), pivot: 1 }));
    }
}

/// Two equal components 37.5 standard deviations apart: the far one has the responsibility e^-703.125 (mpmath), still a normal f64.
#[test]
fn a_tiny_responsibility() {
    let m = Model::new(Kind::Spherical, 2, 1, &[0.5, 0.5], &[0.0, 37.5], &[1.0, 1.0], &mut || false).unwrap();
    let p = m.posterior(&Data::new(&[0.0], 1, 1).unwrap(), &mut || false).unwrap();
    assert_eq!(p.resp[0], 1.0);
    assert!((p.resp[1] / 4.332039538514401e-306 - 1.0).abs() < 1e-12, "{}", p.resp[1]);
}
