//! The checker accepts a result worked out by hand and refuses it with any one number changed.
use aaa_check::*;

/// (4 x + 2) / (x + 1) at 0 .. 5: support points 0 and 1 with values 2 and 3, weights (-1, 2) / sqrt 5;
/// the pole -1 has the residue -2, the zero is -1/2.
struct Case {
    z: Vec<P>,
    f: Vec<P>,
    support: Vec<usize>,
    points: Vec<P>,
    values: Vec<P>,
    weights: Vec<P>,
    error: f64,
    relative: f64,
    bound: f64,
    converged: bool,
    pole: RootReport,
    zero: RootReport,
}

fn case() -> Case {
    let z: Vec<P> = (0..6).map(|i| (i as f64, 0.0)).collect();
    let f = z.iter().map(|z| ((4.0 * z.0 + 2.0) / (z.0 + 1.0), 0.0)).collect();
    let s = 5f64.sqrt();
    let root = |x: f64, residue| RootReport { value: (x, 0.0), support: 0, offset: (x, 0.0), radius: 1.5e-14, isolated: true, residue };
    Case {
        z,
        f,
        support: vec![0, 1],
        points: vec![(0.0, 0.0), (1.0, 0.0)],
        values: vec![(2.0, 0.0), (3.0, 0.0)],
        weights: vec![(-1.0 / s, 0.0), (2.0 / s, 0.0)],
        error: 0.0,
        relative: 0.0,
        bound: 1e-14,
        converged: true,
        pole: root(-1.0, Some((-2.0, 0.0))),
        zero: RootReport { radius: 7e-15, ..root(-0.5, None) },
    }
}

fn fit(c: &Case) -> Result<(), String> {
    check_fit(
        &c.z,
        &c.f,
        &FitReport {
            support: &c.support,
            dropped: &[],
            points: &c.points,
            values: &c.values,
            weights: &c.weights,
            tol: 1e-13,
            max_error: c.error,
            relative_error: c.relative,
            error_bound: c.bound,
            converged: c.converged,
        },
    )
}

fn poles(c: &Case, l: &[RootReport], inf: usize) -> Result<(), String> {
    check_poles(&c.points, &c.values, &c.weights, l, inf)
}

fn zeros(c: &Case, l: &[RootReport], inf: usize) -> Result<(), String> {
    check_zeros(&c.points, &c.values, &c.weights, l, inf)
}

#[test]
fn accepts_the_true_result() {
    let c = case();
    fit(&c).unwrap();
    poles(&c, &[c.pole], 0).unwrap();
    zeros(&c, &[c.zero], 0).unwrap();
}

#[test]
fn refuses_a_changed_fit() {
    let refuse = |what: &str, change: &dyn Fn(&mut Case)| {
        let mut c = case();
        change(&mut c);
        assert!(fit(&c).is_err(), "{what} was accepted");
    };
    refuse("a wrong support index", &|c| c.support[1] = 2);
    refuse("an index out of range", &|c| c.support[1] = 9);
    refuse("an index twice", &|c| c.support[1] = 0);
    refuse("a wrong point", &|c| c.points[1].0 = 1.0 + 1e-15);
    refuse("a wrong value", &|c| c.values[0].0 = 2.0 + 1e-15);
    refuse("a wrong weight", &|c| c.weights = vec![(-0.6, 0.0), (0.8, 0.0)]);
    refuse("weights of length 2", &|c| c.weights.iter_mut().for_each(|w| w.0 *= 2.0));
    refuse("the other sign", &|c| c.weights.iter_mut().for_each(|w| w.0 = -w.0));
    refuse("another phase", &|c| c.weights.iter_mut().for_each(|w| *w = (0.6 * w.0, 0.8 * w.0)));
    refuse("a weight that is NaN", &|c| c.weights[0].0 = f64::NAN);
    refuse("a weight 0", &|c| c.weights = vec![(0.0, 0.0), (1.0, 0.0)]);
    refuse("an understated error", &|c| c.f[4].0 += 1e-6);
    refuse("an overstated error", &|c| (c.error, c.relative, c.bound, c.converged) = (1e-3 * 22.0 / 6.0, 1e-3, 1.0, false));
    refuse("a bound below the error", &|c| {
        c.f[4].0 += 1e-6;
        let m = 22.0 / 6.0;
        (c.error, c.relative, c.converged) = (1e-6, 1e-6 / m, false);
    });
    refuse("an error NaN", &|c| c.relative = f64::NAN);
    refuse("a bound NaN", &|c| c.bound = f64::NAN);
    refuse("a wrong flag", &|c| c.converged = false);
    refuse("errors that differ", &|c| c.error = 1e-3);
}

#[test]
fn refuses_wrong_roots() {
    let c = case();
    let p = c.pole;
    let refuse = |what: &str, l: &[RootReport], inf: usize| assert!(poles(&c, l, inf).is_err(), "{what} was accepted");
    refuse("no pole", &[], 0);
    refuse("no pole, one at infinity", &[], 1);
    let spurious = RootReport { value: (2.5, 0.0), offset: (1.5, 0.0), support: 1, residue: Some((0.0, 0.0)), ..p };
    refuse("a spurious pole", &[p, spurious], 0);
    refuse("a spurious pole instead", &[spurious], 0);
    refuse("a pole a little off", &[RootReport { value: (-1.0 - 1e-12, 0.0), offset: (-1.0 - 1e-12, 0.0), ..p }], 0);
    refuse("value and offset that differ", &[RootReport { value: (-1.0 - 1e-12, 0.0), ..p }], 0);
    refuse("the farther support point", &[RootReport { support: 1, offset: (-2.0, 0.0), ..p }], 0);
    refuse("a residue of the other sign", &[RootReport { residue: Some((2.0, 0.0)), ..p }], 0);
    refuse("a residue a little off", &[RootReport { residue: Some((-2.0 - 1e-10, 0.0)), ..p }], 0);
    refuse("no residue", &[RootReport { residue: None, ..p }], 0);
    refuse("a radius NaN", &[RootReport { radius: f64::NAN, ..p }], 0);
    refuse("NaN", &[RootReport { value: (f64::NAN, 0.0), ..p }], 0);
    assert!(zeros(&c, &[RootReport { value: (0.5, 0.0), offset: (0.5, 0.0), ..c.zero }], 0).is_err());
    assert!(zeros(&c, &[], 1).is_err());
}

#[test]
fn refuses_the_same_root_twice() {
    // 1 / (x - 1) + 1 / x + 1 / (x + 1) = (3 x^2 - 1) / ..: the roots +-1/sqrt 3
    let (z, f, w) = ([(1.0, 0.0), (0.0, 0.0), (-1.0, 0.0)], [(1.0, 0.0), (2.0, 0.0), (5.0, 0.0)], [(1.0, 0.0); 3]);
    let t = 1.0 / 3f64.sqrt();
    let d1 = -1.0 / (t - 1.0f64).powi(2) - 1.0 / (t * t) - 1.0 / (t + 1.0f64).powi(2);
    let root = |s: f64, isolated, radius| {
        let x = s * t;
        let n = 1.0 / (x - 1.0) + 2.0 / x + 5.0 / (x + 1.0);
        let k = if s > 0.0 { 0 } else { 2 };
        let o = if s > 0.0 { t - 1.0 } else { 1.0 - t };
        RootReport { value: (x, 0.0), support: k, offset: (o, 0.0), radius, isolated, residue: Some((n / d1, 0.0)) }
    };
    check_poles(&z, &f, &w, &[root(-1.0, true, 5e-15), root(1.0, true, 5e-15)], 0).unwrap();
    assert!(check_poles(&z, &f, &w, &[root(1.0, false, 1e-14), root(1.0, false, 1e-14)], 0).is_err());
    assert!(check_poles(&z, &f, &w, &[root(-1.0, true, 0.7), root(1.0, true, 0.7)], 0).is_err());
}
