//! Fixed numbers for every public function and every output field, each with the options that change it.
//! The numbers in values.rs are from an independent calculation in 120 digits (tools/fixed.py: normal equations and singular values, straight from the definitions; the program also compares them with NumPy 2.5.1). Numbers written out here are exact, or say where they come from.
use lsq_polyfit::*;
mod values;
use values::*;
const GO: &dyn Fn() -> bool = &|| false;
const U: f64 = f64::EPSILON;
const X: [f64; 8] = [0.5, 1.25, 2.0, 3.5, 4.0, 5.75, 7.0, 9.0];
const Y1: [f64; 8] = [1.0, 2.5, 2.0, -1.0, 0.5, 3.0, 4.0, -2.0];
const Y2: [f64; 8] = [0.25, 0.0, 1.0, 5.0, -3.0, 2.0, 2.0, 1.0];
const W: [f64; 8] = [1.0, 0.5, 2.0, -1.5, 1.0, 0.0, 3.0, 0.25];
const Q: [f64; 3] = [-1.0, 3.0, 11.0];
const WZ: [f64; 6] = [1.0, 2.0, 0.5, 1.0, 1.0, 1.5];
const XL: [f64; 6] = [0.0, 1e-20, 1.0, 2.0, 2.0, 0.0];
const YL: [f64; 6] = [1.0, 2.0, 0.5, 3.0, 4.0, -1.0];
const WL: [f64; 6] = [1.0, 2.0, 0.5, 1.0, 1.5, 1.0];
fn cx(v: &[f64]) -> Vec<C64> { v.chunks_exact(2).map(|v| C64::new(v[0], v[1])).collect() }
fn z() -> Vec<C64> { cx(&[0.0, 0.0, 1.0, 0.5, 2.0, -1.0, 0.5, 1.0, -1.0, 0.25, 1.5, 1.5]) }
fn yz() -> Vec<C64> { cx(&[1.0, 1.0, 0.0, 2.0, 3.0, -1.0, 0.5, 0.5, -2.0, 0.0, 1.0, 4.0]) }
fn flat(v: &[C64]) -> Vec<f64> { v.iter().flat_map(|v| [v.re, v.im]).collect() }
/// Each number to `tol` of itself, or of 1e-3 of the largest if it is smaller than that.
#[track_caller]
fn near(what: &str, a: &[f64], b: &[f64], tol: f64) {
    assert_eq!(a.len(), b.len(), "{what}"); let top = b.iter().fold(0.0f64, |t, v| t.max(v.abs()));
    for (i, (x, y)) in a.iter().zip(b).enumerate() { assert!(x == y || (x - y).abs() <= tol * y.abs().max(1e-3 * top), "{what} {i}: {x:e} for {y:e}"); }
}
/// The estimated errors of well-conditioned results: at least half a unit in the last place, and not more than a few.
#[track_caller]
fn estimates(what: &str, e: &[f64], v: &[f64]) { assert_eq!(e.len(), v.len(), "{what}"); let top = v.iter().fold(0.0f64, |t, v| t.max(v.abs())); for (e, v) in e.iter().zip(v) { assert!(*e >= 0.5 * U * v.abs() && *e <= 2.0 * U * v.abs() + 1e-17 * top, "{what}: {e:e} for {v:e}"); } }
fn times(c: &Covariance<f64>, s: usize) -> Vec<f64> { c.base.iter().map(|v| v * c.factor[s]).collect() }

/// `numpy_polyfit`: all fields of `NumpyFit`, two right-hand sides, weights; `cov`; `rcond`.
#[test]
fn numpy_polyfit_fields() {
    let y = [Y1, Y2].concat(); let run = |rcond, cov| numpy_polyfit(&X, &y, 2, 3, &Options { rcond, w: Some(&W), cov }, GO).unwrap();
    let f = run(None, Cov::Unscaled); near("coef", &f.coef, &NP_COEF, 2.0 * U); estimates("coef_error", &f.coef_error, &NP_COEF); near("residuals", f.residuals.as_ref().unwrap(), &NP_RSS, 4.0 * U); near("singular values", &f.singular_values, &NP_SV, 1e-14);
    assert_eq!((f.rank, f.rank_warning, f.precise, f.rcond), (4, false, true, 8.0 * U)); let c = f.cov.unwrap(); near("cov, unscaled", &c.base, &NP_INV, 4.0 * U); assert_eq!(c.factor, [1.0, 1.0]);
    let c = run(None, Cov::Scaled).cov.unwrap(); near("cov, scaled", &c.base, &NP_INV, 4.0 * U); near("factor", &c.factor, &[NP_RSS[0] / 4.0, NP_RSS[1] / 4.0], 4.0 * U);
    for (r, c, k) in [(0.1, NP_CUT_A, NP_RANK_A), (0.02, NP_CUT_B, NP_RANK_B)] { let f = run(Some(r), Cov::Scaled); near("cut", &f.coef[..4], &c, 1e-14); near("singular values", &f.singular_values, &NP_SV, 1e-14); assert_eq!((f.rank, f.rank_warning, f.rcond, f.precise, f.residuals, f.cov.unwrap_err()), (k, true, r, true, None, CovError::RankDeficient)); estimates("error of a cut fit", &f.coef_error[..4], &c); }
    assert_eq!(run(None, Cov::None).cov.unwrap_err(), CovError::NotAsked); assert_eq!(numpy_polyfit(&X[..4], &Y1[..4], 1, 3, &Options { cov: Cov::Scaled, ..Options::default() }, GO).unwrap().cov.unwrap_err(), CovError::TooFewPoints);
}
/// Estimates where the conditioning shows in them. A cut between two nearly equal singular values: errors of the subspaces are divided by their distance (SPEC.md, the gap factor). And a line, y = x, fitted with degree 5 to years 1950 to 1965.6: the exact answer is 0 0 0 0 1 0.
#[test]
fn estimates_of_sensitive_fits() {
    let see = |c: &[f64], e: &[f64], want: &[f64], most: f64| for i in 0..want.len() { let off = (c[i] - want[i]).abs(); assert!(off <= e[i] && e[i] <= most, "{i}: {off:e}, estimate {:e}", e[i]); };
    let f = numpy_polyfit(&[1.0, 1.0 + 4e-6, -1.0, -1.0 - 4e-6], &[1.0, 2.0, -0.5, 3.0], 1, 3, &Options { rcond: Some(GAP_RCOND[0]), ..Options::default() }, GO).unwrap(); assert!(f.rank == 3 && f.precise); let top = GAP_COEF.iter().fold(0.0f64, |t, v| t.max(v.abs())); see(&f.coef, &f.coef_error, &GAP_COEF, 1e-5 * top);
    let x: Vec<f64> = (0..2000).map(|i| 1950.0 + i as f64 / 128.0).collect(); let f = matlab_polyfit(&x, &x, 5, false, RankDeficient::Basic, GO).unwrap(); assert!(f.precise && f.ill_conditioned); see(&f.p, &f.coef_error, &[0.0, 0.0, 0.0, 0.0, 1.0, 0.0], 1e-11);
}
/// The default rcond is len(x) 2^-52; an rcond outside (0, 1) acts as 2^-53 (SPEC.md: seen in NumPy 2.5.1). For a line on nodes 1 and 1 + h, equally often, s_2 / s_1 is h / 4 to first order: the tangent of half the angle h / 2 between the columns.
#[test]
fn rcond_defaults() {
    let rank = |m: usize, h: f64, rcond| { let x: Vec<f64> = (0..m).map(|i| 1.0 + h * (i % 2) as f64).collect(); numpy_polyfit(&x, &vec![1.0; m], 1, 1, &Options { rcond, ..Options::default() }, GO).unwrap().rank };
    // s_2 / s_1 = 3 units of 2^-52: kept for 2 nodes, cut for 20
    let h = 12.0 * U; assert_eq!((rank(2, h, None), rank(20, h, None), rank(20, h, Some(2.0 * U))), (2, 1, 2)); for r in [0.0, -1.0, 1.0, 7.0] { assert_eq!(rank(20, h, Some(r)), 2); }
    // 2^-54 is below 2^-53
    assert_eq!(rank(20, U, Some(0.0)), 1);
}
/// `numpy_series_fit` and `series_eval` in each basis: default domain and window with all degrees; another domain and window with the degrees 3, 0, 2.
#[test]
fn numpy_series_fit_in_each_basis() {
    type Row<'a> = (Basis, [f64; 2], [(&'a [f64], f64, &'a [f64], &'a [f64], &'a [f64], &'a [f64]); 2]);
    let all: [Row; 6] = [
        (Basis::Power, [-1.0, 1.0], [(&POWER_FULL_COEF, POWER_FULL_RSS[0], &POWER_FULL_SV, &POWER_FULL_INV, &POWER_FULL_MAP, &POWER_FULL_AT), (&POWER_LIST_COEF, POWER_LIST_RSS[0], &POWER_LIST_SV, &POWER_LIST_INV, &POWER_LIST_MAP, &POWER_LIST_AT)]),
        (Basis::Chebyshev, [-1.0, 1.0], [(&CHEBYSHEV_FULL_COEF, CHEBYSHEV_FULL_RSS[0], &CHEBYSHEV_FULL_SV, &CHEBYSHEV_FULL_INV, &CHEBYSHEV_FULL_MAP, &CHEBYSHEV_FULL_AT), (&CHEBYSHEV_LIST_COEF, CHEBYSHEV_LIST_RSS[0], &CHEBYSHEV_LIST_SV, &CHEBYSHEV_LIST_INV, &CHEBYSHEV_LIST_MAP, &CHEBYSHEV_LIST_AT)]),
        (Basis::Legendre, [-1.0, 1.0], [(&LEGENDRE_FULL_COEF, LEGENDRE_FULL_RSS[0], &LEGENDRE_FULL_SV, &LEGENDRE_FULL_INV, &LEGENDRE_FULL_MAP, &LEGENDRE_FULL_AT), (&LEGENDRE_LIST_COEF, LEGENDRE_LIST_RSS[0], &LEGENDRE_LIST_SV, &LEGENDRE_LIST_INV, &LEGENDRE_LIST_MAP, &LEGENDRE_LIST_AT)]),
        (Basis::Laguerre, [0.0, 1.0], [(&LAGUERRE_FULL_COEF, LAGUERRE_FULL_RSS[0], &LAGUERRE_FULL_SV, &LAGUERRE_FULL_INV, &LAGUERRE_FULL_MAP, &LAGUERRE_FULL_AT), (&LAGUERRE_LIST_COEF, LAGUERRE_LIST_RSS[0], &LAGUERRE_LIST_SV, &LAGUERRE_LIST_INV, &LAGUERRE_LIST_MAP, &LAGUERRE_LIST_AT)]),
        (Basis::Hermite, [-1.0, 1.0], [(&HERMITE_FULL_COEF, HERMITE_FULL_RSS[0], &HERMITE_FULL_SV, &HERMITE_FULL_INV, &HERMITE_FULL_MAP, &HERMITE_FULL_AT), (&HERMITE_LIST_COEF, HERMITE_LIST_RSS[0], &HERMITE_LIST_SV, &HERMITE_LIST_INV, &HERMITE_LIST_MAP, &HERMITE_LIST_AT)]),
        (Basis::HermiteE, [-1.0, 1.0], [(&HERMITEE_FULL_COEF, HERMITEE_FULL_RSS[0], &HERMITEE_FULL_SV, &HERMITEE_FULL_INV, &HERMITEE_FULL_MAP, &HERMITEE_FULL_AT), (&HERMITEE_LIST_COEF, HERMITEE_LIST_RSS[0], &HERMITEE_LIST_SV, &HERMITEE_LIST_INV, &HERMITEE_LIST_MAP, &HERMITEE_LIST_AT)]),
    ];
    let o = Options { w: Some(&W), cov: Cov::Unscaled, ..Options::default() };
    for (b, window, cases) in all { assert_eq!(b.numpy_domain(), window); for (list, (coef, rss, sv, inv, map, at)) in cases.into_iter().enumerate() {
        let degs: &[usize] = if list == 1 { &[3, 0, 2] } else { &[0, 1, 2, 3, 4] }; let (d, w) = if list == 1 { ([-1.0, 10.0], [-0.5, 2.5]) } else { ([0.5, 9.0], window) }; let own = |v| if list == 1 { Some(v) } else { None };
        let s = numpy_series_fit(b, &X, &Y1, 1, degs, own(d), own(w), &o, GO).unwrap(); let n = format!("{b:?} {list}"); let want = if list == 1 { vec![coef[0], 0.0, coef[1], coef[2]] } else { coef.to_vec() };
        assert_eq!((s.basis, s.domain, s.window, s.offset, s.scale), (b, d, w, map[0], map[1]), "{n}"); near(&n, &s.fit.coef, &want, 4.0 * U); estimates(&n, &s.fit.coef_error, &want); near(&n, s.fit.residuals.as_ref().unwrap(), &[rss], 8.0 * U); near(&n, &s.fit.singular_values, sv, 1e-13); assert_eq!((s.fit.rank, s.fit.precise, s.fit.rank_warning), (coef.len(), true, false)); near(&n, &s.fit.cov.unwrap().base, inv, 8.0 * U);
        // (the values belong to the exact coefficients; for Laguerre's on [0, 1] these cancel 5 digits)
        near(&n, &series_eval(b, &s.fit.coef, &Q, s.offset, s.scale, GO).unwrap(), at, 1e-10);
    } }
    // B_4 at 1/2 and 3 by hand: x^4, T_4 = 8x^4 - 8x^2 + 1, P_4 = (35x^4 - 30x^2 + 3)/8, L_4 = (x^4 - 16x^3 + 72x^2 - 96x + 24)/24, H_4 = 16x^4 - 48x^2 + 12, He_4 = x^4 - 6x^2 + 3
    for (b, v) in [(Basis::Power, [0.0625, 81.0]), (Basis::Chebyshev, [-0.5, 577.0]), (Basis::Legendre, [-0.2890625, 321.0]), (Basis::Laguerre, [-7.9375 / 24.0, 33.0 / 24.0]), (Basis::Hermite, [1.0, 876.0]), (Basis::HermiteE, [1.5625, 30.0])] { near("B_4", &series_eval(b, &[0.0, 0.0, 0.0, 0.0, 1.0], &[0.0, 1.0], 0.5, 2.5, GO).unwrap(), &v, U); }
    // a single node: its default domain is one wider on each side; so x = 3 + t is mapped to t
    let s = numpy_series_fit(Basis::Power, &[3.0; 2], &[1.0, 2.0], 1, &[0], None, None, &Options::default(), GO).unwrap(); assert_eq!((s.domain, s.offset, s.scale), ([2.0, 4.0], -3.0, 1.0));
}
/// numpy.polynomial.polyutils.mapparms: its documented examples, and a complex one: 0 -> 1, 1 + i -> 1 + 2i is t = 1 + (1 + i) x.
#[test]
fn map_params_values() {
    assert_eq!(map_params([-1.0, 1.0], [-1.0, 1.0]).unwrap(), (0.0, 1.0)); assert_eq!(map_params([1.0, -1.0], [-1.0, 1.0]).unwrap(), (0.0, -1.0)); assert_eq!(map_params([0.0, 4.0], [1.0, 3.0]).unwrap(), (1.0, 0.5));
    let c = C64::new; assert_eq!(map_params([c(0.0, 0.0), c(1.0, 1.0)], [c(1.0, 0.0), c(1.0, 2.0)]).unwrap(), (c(1.0, 0.0), c(1.0, 1.0))); assert_eq!(map_params([1.0, 1.0], [0.0, 1.0]), Err(Error::Domain)); assert_eq!(map_params([0.0, 1.0], [0.0, f64::INFINITY]), Err(Error::Domain));
}
/// Complex nodes, values and results: the fit, its covariance (Hermitian) and a cut.
#[test]
fn numpy_series_fit_complex() {
    let u = Some([C64::new(-1.0, 0.0), C64::new(1.0, 0.0)]); let run = |rcond| numpy_series_fit(Basis::Legendre, &z(), &yz(), 1, &[0, 1, 2], u, u, &Options { rcond, w: Some(&WZ), cov: Cov::Unscaled }, GO).unwrap().fit;
    let f = run(None); near("coef", &flat(&f.coef), &CX_COEF, 4.0 * U); for (e, v) in f.coef_error.iter().zip(&f.coef) { assert!(*e >= 0.5 * U * v.size() && *e <= 2.0 * U * v.size()); } near("residuals", &f.residuals.unwrap(), &CX_RSS, 8.0 * U); near("sv", &f.singular_values, &CX_SV, 1e-14); near("cov", &flat(&f.cov.unwrap().base), &CX_INV, 8.0 * U);
    let f = run(Some(0.5)); assert_eq!(f.rank, CX_RANK); near("cut", &flat(&f.coef), &CX_CUT, 1e-14);
}
/// `matlab_polyfit`: p, S.R, S.df, S.normr, S.rsquared, mu, `collinearity`, with and without normalization; `predict`, `polyval` and `polyval_delta`.
#[test]
fn matlab_polyfit_fields() {
    let all = [(false, &ML_P, &ML_R, ML_NORMR[0], ML_RSQ[0], [0.0, 1.0], ML_COLL[0], &ML_AT, &ML_DELTA), (true, &MLN_P, &MLN_R, MLN_NORMR[0], MLN_RSQ[0], MLN_MU, MLN_COLL[0], &MLN_AT, &MLN_DELTA)];
    for (norm, p, r, normr, rsq, mu, coll, at, delta) in all {
        let f = matlab_polyfit(&X, &Y1, 3, norm, RankDeficient::Basic, GO).unwrap(); near("p", &f.p, p, 2.0 * U); estimates("coef_error", &f.coef_error, p); near("R", &f.s.r, r, 1e-14); near("normr", &[f.s.normr], &[normr], 4.0 * U); near("rsquared", &[f.s.rsquared], &[rsq], 4.0 * U); near("mu", &[f.mu.0, f.mu.1], &mu, U);
        near("collinearity", &[f.collinearity], &[coll], 1e-13); assert_eq!((f.s.df, f.s.rows, &f.s.perm[..], f.rank_deficient, f.ill_conditioned, f.degenerate_scale, f.precise), (4, 4, &[0, 1, 2, 3][..], false, false, false, true));
        let (v, d, ev, ed) = f.predict(&Q, GO).unwrap(); near("predict", &v, at, 4.0 * U); near("delta", &d, delta, 8.0 * U); estimates("error of predict", &ev, at); for (e, d) in ed.iter().zip(delta) { assert!(*e >= 0.5 * U * d && *e <= 32.0 * U * d); }
        near("polyval", &polyval(&f.p, &Q, f.mu, GO).unwrap(), at, 1e-13); let (v, d, e) = polyval_delta(&f.p, &Q, &f.s.r, f.s.df, f.s.normr, f.mu, GO).unwrap(); near("polyval_delta", &v, at, 1e-13); near("delta from S", &d, delta, 1e-12); for ((d, e), want) in d.iter().zip(&e).zip(delta) { assert!((d - want).abs() <= *e && *e <= 2000.0 * U * want, "{e:e}"); }
    }
}
#[test]
fn matlab_polyfit_complex() {
    for (norm, p, r, normr, rsq, mu, coll, at, delta) in [(false, MLC_P, MLC_R, MLC_NORMR[0], MLC_RSQ[0], (C64::new(0.0, 0.0), 1.0), MLC_COLL[0], MLC_AT, MLC_DELTA), (true, MLCN_P, MLCN_R, MLCN_NORMR[0], MLCN_RSQ[0], (C64::new(MLCN_MU[0], MLCN_MU[1]), MLCN_MU[2]), MLCN_COLL[0], MLCN_AT, MLCN_DELTA)] {
        let f = matlab_polyfit(&z(), &yz(), 2, norm, RankDeficient::Basic, GO).unwrap(); near("p", &flat(&f.p), &p, 4.0 * U); near("R", &flat(&f.s.r), &r, 1e-14); near("normr, rsquared", &[f.s.normr, f.s.rsquared], &[normr, rsq], 4.0 * U); assert_eq!((f.mu.0, f.s.df), (mu.0, 3)); near("mu, collinearity", &[f.mu.1, f.collinearity], &[mu.1, coll], 1e-14);
        let q = [C64::new(0.5, 0.5), C64::new(3.0, -2.0)]; let (v, d, _, _) = f.predict(&q, GO).unwrap(); near("predict", &flat(&v), &at, 4.0 * U); near("delta", &d, &delta, 8.0 * U); near("polyval", &flat(&polyval(&f.p, &q, f.mu, GO).unwrap()), &at, 1e-14); near("polyval_delta", &polyval_delta(&f.p, &q, &f.s.r, 3, f.s.normr, f.mu, GO).unwrap().1, &delta, 1e-14);
    }
    // real nodes with complex values y1 + i y2, at a real and a complex point: each part is a fit by itself
    let y: Vec<C64> = Y1.iter().zip(&Y2).map(|(a, b)| C64::new(*a, *b)).collect(); let x: Vec<C64> = X.iter().map(|v| C64::new(*v, 0.0)).collect(); let f = matlab_polyfit(&x, &y, 3, false, RankDeficient::Basic, GO).unwrap(); let part = |y: &[f64]| matlab_polyfit(&X, y, 3, false, RankDeficient::Basic, GO).unwrap(); let (a, b) = (part(&Y1), part(&Y2));
    near("parts", &f.p.iter().map(|v| v.re).collect::<Vec<_>>(), &ML_P, 2.0 * U); assert!(f.p.iter().zip(&b.p).all(|(v, b)| v.im == *b)); near("normr", &[f.s.normr], &[a.s.normr.hypot(b.s.normr)], 4.0 * U); near("errors", &f.coef_error, &a.coef_error.iter().zip(&b.coef_error).map(|(a, b)| a + b).collect::<Vec<_>>(), U);
    let q = [C64::new(3.0, 0.0), C64::new(3.0, 1.0)]; let (v, d, e, _) = f.predict(&q, GO).unwrap(); let w = polyval(&f.p, &q, f.mu, GO).unwrap(); near("values", &flat(&v), &flat(&w), 1e-13); near("delta", &d, &polyval_delta(&f.p, &q, &f.s.r, 4, f.s.normr, f.mu, GO).unwrap().1, 1e-13); assert!(e.iter().all(|e| *e > 1e-17 && *e < 1e-14)); near("real point", &[v[0].re], &[ML_AT[1]], 1e-14);
}
/// `collinearity` of fits solved in long arithmetic, at any scale of the nodes, by either rule; `ill_conditioned`, which hangs on it, on both sides of its limit 2^52/max(m, n+1) (the third has 0.91 of it, the fourth 1.25). It was a power of 2^0.5 before, up to 2 times too small or 1.42 times too large.
#[test]
fn collinearity_from_long_arithmetic() {
    fn check<S: Scalar>(x: &[S], n: usize, want: f64, ill: bool) {
        for rule in [RankDeficient::Basic, RankDeficient::LowestDegree] { for e in [0, 40, -7] { let x: Vec<S> = x.iter().map(|v| { let (a, b) = v.parts(); S::new(a * -(2f64.powi(e)), b * -(2f64.powi(e))) }).collect();
            let f = matlab_polyfit(&x, &x, n, false, rule, GO).unwrap(); near("collinearity", &[f.collinearity], &[want], 4.0 * U); assert_eq!((f.ill_conditioned, f.rank_deficient), (ill, false), "{want:e}"); } }
    }
    let x: Vec<f64> = (0..20).map(|i| 1.0 / (i as f64 + 1.3)).collect();
    check(&[0.0, 1e-30, 1.0], 2, COLLS[0], true); check(&x, 12, COLLS[1], false);
    check(&[-0.6081749920848567, -0.6081749920848573, 0.6480180643568252, 0.7443201192940756], 3, COLLS[2], false); check(&[3.747618085265151e-10, 3.747618085265154e-10, -5.81665888472648e-10], 2, COLLS[3], true);
    check(&cx(&[0.0, 0.0, 0.0, 1e-20, 0.0, 1.0, 1.0, 1.0, -1.0, 0.0]), 4, COLLS[4], true);
}
/// Two of the four distinct nodes are 1e-20 apart: long arithmetic, all outputs.
#[test]
fn long_arithmetic_fields() {
    let f = matlab_polyfit(&XL, &YL, 3, false, RankDeficient::Basic, GO).unwrap(); near("p", &f.p, &LONG_P, 4.0 * U); estimates("coef_error", &f.coef_error, &LONG_P); near("R", &f.s.r, &LONG_R, 4.0 * U); near("normr, rsquared", &[f.s.normr, f.s.rsquared], &[LONG_NORMR[0], LONG_RSQ[0]], 4.0 * U); assert_eq!((f.s.df, f.precise, f.ill_conditioned, f.rank_deficient), (2, true, true, false));
    near("collinearity", &[f.collinearity], &LONG_COLL, 4.0 * U); let (v, d, ev, ed) = f.predict(&[0.5, 4.0], GO).unwrap(); near("predict", &v, &LONG_AT, 4.0 * U); near("delta", &d, &LONG_DELTA, 8.0 * U); estimates("error of predict", &ev, &LONG_AT); assert!(ed.iter().zip(&d).all(|(e, d)| *e > 0.5 * U * d && *e < 32.0 * U * d));
    // values from S.R alone: the condition number is beyond 2^46, no digits are claimed
    let (_, _, e) = polyval_delta(&f.p, &[0.5], &f.s.r, f.s.df, f.s.normr, f.mu, GO).unwrap(); assert_eq!(e, [f64::INFINITY]);
    for (k, coef, rss, sv, inv) in [(0, &LONGNP_COEF, LONGNP_RSS[0], &LONGNP_SV, &LONGNP_INV), (300, &LONGBIG_COEF, LONGBIG_RSS[0], &LONGBIG_SV, &LONGBIG_INV)] {
        let w = WL.map(|v| v * 2f64.powi(k)); let run = |cov| numpy_polyfit(&XL, &YL, 1, 3, &Options { rcond: Some(1e-40), w: Some(&w), cov }, GO).unwrap(); let f = run(Cov::Unscaled); near("coef", &f.coef, coef, 4.0 * U); near("rss", f.residuals.as_ref().unwrap(), &[rss], 4.0 * U); near("sv", &f.singular_values, sv, 1e-14); near("cov", &f.cov.as_ref().unwrap().base, inv, 8.0 * U); assert!(f.rank == 4 && f.precise);
        let f = run(Cov::Scaled); let want: Vec<f64> = inv.iter().map(|v| v * (rss / 2.0)).collect(); near("cov times factor", &times(f.cov.as_ref().unwrap(), 0), &want, 16.0 * U); near("rss", f.residuals.as_ref().unwrap(), &[rss], 4.0 * U);
    }
}
/// The same with ordinary nodes and weights times 2^300: `residuals` and the covariance's factors with their powers of 4.
#[test]
fn huge_weights() {
    let w = W.map(|v| v * 2f64.powi(300)); let f = numpy_polyfit(&X, &Y1, 1, 3, &Options { w: Some(&w), cov: Cov::Scaled, ..Options::default() }, GO).unwrap(); let k = 2f64.powi(600); near("residuals", &f.residuals.unwrap(), &[NP_RSS[0] * k], 4.0 * U); let c = f.cov.unwrap(); near("cov", &times(&c, 0), &NP_INV.map(|v| v * (NP_RSS[0] / 4.0)), 16.0 * U); assert!(c.factor[0] < 100.0);
}
/// `orth_fit` with and without weights, real and complex: value, estimate, `norm_residual`, `degree`; the third NumPy fit's function.
#[test]
fn orth_fit_fields() {
    let f = orth_fit(&X, &Y1, Some(&W), 3, GO).unwrap(); let (v, e) = f.eval(&Q, GO).unwrap(); near("values", &v, &ORTH_AT, 2.0 * U); estimates("errors", &e, &ORTH_AT); near("norm_residual", &[f.norm_residual], &ORTH_NORM, 4.0 * U); assert_eq!((f.degree, f.precise), (3, true));
    let f = orth_fit(&X, &Y1, None, 3, GO).unwrap(); near("values", &f.eval(&Q, GO).unwrap().0, &ML_AT, 2.0 * U); near("norm_residual", &[f.norm_residual], &ML_NORMR, 4.0 * U);
    let f = orth_fit(&z(), &yz(), Some(&WZ), 2, GO).unwrap(); near("values", &flat(&f.eval(&[C64::new(0.5, 0.5)], GO).unwrap().0), &ORTH_CX_AT, 4.0 * U); near("norm_residual", &[f.norm_residual], &ORTH_CX_NORM, 4.0 * U);
    // four coefficients through the two distinct nodes: the degree is lowered, the values are the means
    let f = orth_fit(&[1.0, 1.0, 3.0], &[2.0, 4.0, 9.0], None, 3, GO).unwrap(); assert_eq!((f.degree, f.precise), (1, true)); near("means", &f.eval(&[1.0, 3.0, 2.0], GO).unwrap().0, &[3.0, 9.0, 6.0], 2.0 * U); near("norm_residual", &[f.norm_residual], &[2f64.sqrt()], 2.0 * U); let (v, e) = f.eval(&[f64::NAN], GO).unwrap(); assert!(v[0].is_nan() && e[0].is_nan());
    // long arithmetic, weights not 1: the same nodes and weights as LONGNP
    let f = orth_fit(&XL, &YL, Some(&WL), 3, GO).unwrap(); near("long norm_residual", &[f.norm_residual], &[LONGNP_RSS[0].sqrt()], 4.0 * U); assert_eq!((f.degree, f.precise), (3, true));
}
/// `r_poly`, its `predict` and `lm`, at nodes scaled by a power of 2 inside.
#[test]
fn r_poly_fields() {
    let f = r_poly(&X, 3, GO).unwrap(); near("alpha", &f.alpha, &POLY_ALPHA, 4.0 * U); near("norm2", &f.norm2, &POLY_NORM2, 8.0 * U); near("z", &f.z, &POLY_Z, 1e-14); let (v, e) = f.predict(&Q, GO).unwrap(); near("predict", &v, &POLY_AT, 1e-14); assert!(e.iter().zip(&POLY_AT).all(|(e, v)| *e >= 0.5 * U * v.abs() && *e < 1e-13)); near("lm", &f.lm(&Y1, GO).unwrap(), &POLY_LM, 1e-14);
}
/// SPEC.md: `precise` is about the coefficients. Years as they are, degree 8 and 5 nodes: p is right (it is short, so its values can't be), and only the estimate says that the values have no digit; normalization or `LowestDegree` give them.
#[test]
fn precise_is_about_the_coefficients() {
    let x: Vec<f64> = (1950..1955).map(f64::from).collect(); let y = [1.0, -0.966, 0.5, 0.8, -0.3]; let go = |norm, rule| { let f = matlab_polyfit(&x, &y, 8, norm, rule, GO).unwrap(); assert!(f.precise && f.rank_deficient); let (v, _, e, _) = f.predict(&x, GO).unwrap(); for i in 0..5 { assert!((v[i] - y[i]).abs() <= e[i]); } (v, e) };
    let (_, e) = go(false, RankDeficient::Basic); assert!(e.iter().all(|e| *e > 1.0)); for (norm, rule) in [(true, RankDeficient::Basic), (false, RankDeficient::LowestDegree)] { let (v, e) = go(norm, rule); near("values", &v, &y, 1e-14); assert!(e.iter().all(|e| *e < 1e-13)); }
}
/// The pivots of `Basic`: nodes -1, 0, 1 for five powers. The constant has the largest norm; then x^3 and x tie exactly and the higher power is taken; then x^4 and x^2. (`perm` counts from the highest power.)
#[test]
fn ties_go_to_the_higher_power() {
    // also at nodes whose normalized values are only nearly -1, 0, 1
    for x in [[-1.0, 0.0, 1.0], [0.1, 0.2, 0.3]] { let f = matlab_polyfit(&x, &[1.0, 2.0, 4.0], 4, true, RankDeficient::Basic, GO).unwrap(); assert_eq!(f.s.perm[..3], [4, 1, 0]); near("p", &f.p, &[0.5, 1.5, 0.0, 0.0, 2.0], 1e-14); assert_eq!(f.s.rows, 3); }
}
/// `polyval` where its Horner's rule in doubles has no digit, with mu; `polyval_delta` on a line by hand: R = diag(2, 3), so |v R^-1|^2 = t^2 / 4 + 1 / 9.
#[test]
fn polyval_and_delta_by_hand() {
    let p = [1.0, -7.0, 21.0, -35.0, 35.0, -21.0, 7.0, -1.0]; assert_eq!(polyval(&p, &[1.015625], (0.0, 1.0), GO).unwrap(), [2f64.powi(-42)]); assert_eq!(polyval(&[2.0, 1.0], &[7.0], (3.0, 2.0), GO).unwrap(), [5.0]);
    let (y, d, e) = polyval_delta(&[2.0, 1.0], &[7.0], &[2.0, 0.0, 0.0, 3.0], 4, 6.0, (3.0, 2.0), GO).unwrap(); assert_eq!(y, [5.0]); near("delta", &d, &[3.0 * (1.0f64 + 1.0 + 1.0 / 9.0).sqrt()], 2.0 * U); assert!(e[0] > 0.0 && e[0] < 10.0 * U * d[0]);
    // condition 1.4e14 of a triangle with scaled columns is beyond 2^46 = 7.0e13, 1.4e13 isn't
    let est = |h: f64| polyval_delta(&[1.0, 1.0], &[0.0], &[1.0, 0.0, 1.0, h], 1, 1.0, (0.0, 1.0), GO).unwrap().2[0]; assert_eq!(est(1e-14), f64::INFINITY); assert!(est(1e-3).is_finite());
}
/// The arithmetic behind the generic functions, which is public because their bounds name it.
#[test]
fn double_double_numbers() {
    let ok = |v: Dd, k: usize, all: &[f64]| { assert_eq!(v.hi, all[2 * k], "{k}"); assert!((v.lo - all[2 * k + 1]).abs() <= 16.0 * U * U * v.hi.abs(), "{k}: {:e} {:e}", v.lo, all[2 * k + 1]); };
    let (a, b) = (Dd::from_prod(0.1, 0.3), Dd::from_diff(0.7, 1e-17)); for (k, v) in [a, b, a.mul(b), a.add(b), a.sub(b), a.div(b), a.sqrt(), a.mul_f(0.3), a.abs2()].into_iter().enumerate() { ok(v, k, &DD); }
    ok(a.mul_v(b), 2, &DD); ok(a.add_v(b), 3, &DD); ok(a.mul_f_v(0.3), 7, &DD); ok(a.mul_s(0.3), 7, &DD); ok(a.mul_s_v(0.3), 7, &DD); ok(b.neg().neg(), 1, &DD); ok(a.pow2(3).pow2(-3), 0, &DD); ok(a.scale(b), 2, &DD); assert_eq!((Dd::ONE.hi, Dd::of(2.5).f(), Dd::ZERO.sub(Dd::ONE).sqrt().hi, a.pow2(3).hi, a.neg().hi), (1.0, 2.5, 0.0, 8.0 * a.hi, -a.hi)); assert_eq!((a.conj(), a.re(), Dd::real(a), Dd::join(a.hi(), a.lo()), a.rough()), (a, a, a, a, (a.hi, 0.0)));
    let (z, u) = (Cdd { re: a, im: b }, Cdd { re: b, im: a.neg() }); let c = |v: Cdd, k: usize| { ok(v.re, 2 * k, &CDD); ok(v.im, 2 * k + 1, &CDD); }; let s = C64::new(0.3, -0.7); c(z.mul(u), 0); c(z.mul_v(u), 0); c(z.conj().mul(u).add(z.mul(z)), 1); c(z.mul_s(s), 2); c(z.mul_s_v(s), 2);
    // a . b and y + A x of split numbers: (1 + 2^-60) (3 + 2^-60) + 2 * 5 = 13 + 2^-58
    let t = 2f64.powi(-60); let v = f64::dotw(&[1.0, 2.0], &[t, 0.0], &[3.0, 5.0], &[t, 0.0]); assert_eq!((v.hi, v.lo), (13.0, 4.0 * t)); let (h, l) = f64::product(&[1.0, 2.0], &[t, 0.0], &[3.0], &[t], &[10.0, 1.0], &[0.0, t]); assert_eq!((h, l), (vec![13.0, 7.0], vec![4.0 * t, 3.0 * t]));
    // conj(1 + 2i) (3 + 4i) = 11 - 2i, and (1 + 2i) (3 + 4i) + 1 = -4 + 10i
    let (p, q, o) = ([C64::new(1.0, 2.0)], [C64::new(3.0, 4.0)], [C64::new(0.0, 0.0)]); let v = C64::dotw(&p, &o, &q, &o); assert_eq!((v.hi(), v.lo()), (C64::new(11.0, -2.0), o[0])); assert_eq!(C64::product(&p, &o, &q, &o, &[C64::new(1.0, 0.0)], &o).0, [C64::new(-4.0, 10.0)]);
    let s = C64::new(3.0, -4.0); assert_eq!((s.size(), s.abs2(), s.conj(), s.parts(), s.finite(), s.is_real(), 2.5f64.size(), EPS), (5.0, 25.0, C64::new(3.0, 4.0), (3.0, -4.0), true, false, 2.5, 2f64.powi(-52)));
}
/// Each public function that takes `cancel` stops with `Err(Cancelled)` wherever it asks.
#[test]
fn every_function_can_be_cancelled() {
    fn all<T>(name: &str, f: impl Fn(&dyn Fn() -> bool) -> Result<T, Error>) { let n = std::cell::Cell::new(0u32); f(&|| { n.set(n.get() + 1); false }).ok().unwrap(); let calls = n.get(); assert!(calls > 0, "{name}"); for k in [1, calls.div_ceil(2), calls] { n.set(0); let e = f(&|| { n.set(n.get() + 1); n.get() == k }).err(); assert_eq!(e, Some(Error::Cancelled), "{name} at {k} of {calls}"); } }
    let o = Options { cov: Cov::Unscaled, ..Options::default() }; let m = matlab_polyfit(&X, &Y1, 3, false, RankDeficient::Basic, GO).unwrap(); let v = orth_fit(&X, &Y1, None, 3, GO).unwrap(); let r = r_poly(&X, 3, GO).unwrap();
    all("numpy_polyfit", |c| numpy_polyfit(&XL, &YL, 1, 3, &o, c)); all("numpy_series_fit", |c| numpy_series_fit(Basis::Legendre, &X, &Y1, 1, &[0, 2], None, None, &o, c)); all("matlab_polyfit", |c| matlab_polyfit(&XL, &YL, 3, false, RankDeficient::Basic, c)); all("orth_fit", |c| orth_fit(&XL, &YL, None, 3, c)); all("r_poly", |c| r_poly(&X, 3, c));
    all("polyval", |c| polyval(&m.p, &Q, m.mu, c)); all("polyval_delta", |c| polyval_delta(&m.p, &Q, &m.s.r, 4, 1.0, m.mu, c)); all("series_eval", |c| series_eval(Basis::Power, &Y1, &Q, 0.0, 1.0, c)); all("predict", |c| m.predict(&Q, c)); all("eval", |c| v.eval(&Q, c)); all("RPoly::predict", |c| r.predict(&Q, c)); all("lm", |c| r.lm(&Y1, c));
}
/// The only limit on size is the address range, refused before anything is allocated.
#[test]
fn too_large() {
    let e = |r: Result<(), Error>| assert_eq!(r, Err(Error::TooLarge)); let o = Options::default(); let n = isize::MAX as usize / 8;
    for n in [n, n - 1, usize::MAX] { e(numpy_polyfit(&X, &Y1, 1, n, &o, GO).map(|_| ())); e(numpy_series_fit(Basis::Power, &X, &Y1, 1, &[n], None, None, &o, GO).map(|_| ())); e(matlab_polyfit(&X, &Y1, n, false, RankDeficient::Basic, GO).map(|_| ())); e(orth_fit(&X, &Y1, None, n, GO).map(|_| ())); }
    e(numpy_polyfit(&X, &Y1, n, 1, &o, GO).map(|_| ())); assert_eq!(polyval_delta(&vec![0.0; 4097], &Q, &[], 1, 1.0, (0.0, 1.0), GO).unwrap_err(), Error::Dimension);
}
/// More than 4096 coefficients or right-hand sides, once refused as too large.
#[test]
fn many_coefficients_and_right_hand_sides() {
    // y_q = q + (q + 1) x at x = -1, 0, 1, 2, with a residual of the same shape in every column
    let (x, o) = ([-1.0, 0.0, 1.0, 2.0], Options::default()); let k = 5000; let y: Vec<f64> = (0..k).flat_map(|q| x.iter().zip([1.0, -1.0, -1.0, 1.0]).map(move |(x, r)| q as f64 + (q + 1) as f64 * x + r)).collect();
    let f = numpy_polyfit(&x, &y, k, 1, &o, GO).unwrap(); assert!(f.precise); for (q, c) in f.coef.chunks_exact(2).enumerate() { assert_eq!(c, [(q + 1) as f64, q as f64]); } assert!(f.residuals.unwrap().iter().all(|r| *r == 4.0));
    // through 0, 1 and -1 with values 0, 3 and 1: x + 2 x^2, spread by the least norm over the odd and the even powers
    let (x, y) = ([-1.0, 0.0, 1.0], [1.0, 0.0, 3.0]); let f = numpy_polyfit(&x, &y, 1, 4100, &o, GO).unwrap(); assert_eq!((f.rank, f.coef.len()), (3, 4101)); for (i, c) in f.coef.iter().rev().enumerate() { let v = if i == 0 { 0.0 } else if i % 2 == 1 { 1.0 / 2050.0 } else { 2.0 / 2050.0 }; assert!((c - v).abs() < 1e-18, "{i}: {c}"); }
    let f = matlab_polyfit(&x, &y, 4100, false, RankDeficient::LowestDegree, GO).unwrap(); assert!(f.rank_deficient); assert_eq!(f.p[4098..], [2.0, 1.0, 0.0]); assert!(f.p[..4098].iter().all(|v| *v == 0.0));
}
