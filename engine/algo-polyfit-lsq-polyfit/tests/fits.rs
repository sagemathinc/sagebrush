//! The pack against the independent exact solver in check/, documented and black-box reference values, and the special inputs of SPEC.md.
use lsq_polyfit::*;
use lsq_polyfit_check as ck;
const GO: &dyn Fn() -> bool = &|| false;
struct Rng(u64);
impl Rng {
    fn next(&mut self) -> u64 { self.0 ^= self.0 << 13; self.0 ^= self.0 >> 7; self.0 ^= self.0 << 17; self.0.wrapping_mul(0x2545F4914F6CDD1D) >> 11 }
    fn below(&mut self, n: usize) -> usize { (self.next() % n as u64) as usize }
    fn unit(&mut self) -> f64 { self.next() as f64 / (1u64 << 53) as f64 }
    fn sym(&mut self) -> f64 { 2.0 * self.unit() - 1.0 }
}
const ALL: [(Basis, ck::Family); 6] = [(Basis::Power, ck::Family::Power), (Basis::Chebyshev, ck::Family::Chebyshev), (Basis::Legendre, ck::Family::Legendre), (Basis::Laguerre, ck::Family::Laguerre), (Basis::Hermite, ck::Family::Hermite), (Basis::HermiteE, ck::Family::HermiteE)];
fn pairs<S: Scalar>(v: &[S]) -> Vec<(f64, f64)> { v.iter().map(|a| a.parts()).collect() }
fn nodes<S: Scalar>(r: &mut Rng, m: usize) -> Vec<S> {
    let k = r.below(6); (0..m).map(|i| { let a = match k { 0 => i as f64, 1 => 1900.0 + 10.0 * i as f64, 2 => r.sym(), 3 => r.below(m) as f64 - 3.0, 4 => 100.0 + r.unit(), _ => (3.14 * i as f64 / m as f64).cos() * 1e-3 }; S::new(a, r.sym() * if k == 5 { 1e-3 } else { 1.0 }) }).collect()
}
fn distinct<S: Scalar>(x: &[S], w: Option<&[f64]>) -> usize { let mut v: Vec<_> = x.iter().enumerate().filter(|(i, _)| w.map_or(true, |w| w[*i] != 0.0)).map(|(_, a)| a.parts()).collect(); v.sort_by(|a, b| a.partial_cmp(b).unwrap()); v.dedup(); v.len() }
const E: f64 = EPS;

fn sweep_numpy<S: Scalar>(seed: u64, cases: usize) {
    let mut r = Rng(seed); let mut checked = 0;
    for case in 0..cases {
        let m = 1 + r.below(14); let n = r.below(7); let x: Vec<S> = nodes(&mut r, m); let q = 1 + r.below(2); let y: Vec<S> = (0..m * q).map(|_| S::new(r.sym(), r.sym())).collect();
        let w: Vec<f64> = (0..m).map(|_| [1.0, 0.0, 2.5, -1.0, r.unit()][r.below(5)]).collect(); let w = if r.below(2) == 0 { Some(&w[..]) } else { None }; let (b, f) = ALL[r.below(6)];
        let degs: Vec<usize> = if r.below(3) == 0 { (0..=n).filter(|_| r.below(2) == 0).collect() } else { (0..=n).collect() }; if degs.is_empty() { continue; } let p = degs.len(); let top = degs[p - 1];
        let u = [S::new(-1.0, 0.0), S::new(1.0, 0.0)]; let o = Options { rcond: Some(1e-300), w, cov: Cov::Unscaled }; let fit = numpy_series_fit(b, &x, &y, q, &degs, Some(u), Some(u), &o, GO).unwrap().fit;
        if distinct(&x, w) <= top { continue; }
        assert_eq!(fit.rank, p, "case {case}"); assert!(fit.precise);
        for s in 0..q {
            let e = ck::solve(&ck::Problem { family: f, x: &pairs(&x), y: &pairs(&y[s * m..(s + 1) * m]), w: w.unwrap_or(&[]), degrees: &degs }).unwrap(); let c: Vec<_> = degs.iter().map(|&d| fit.coef[s * (top + 1) + d].parts()).collect();
            let err = e.coef_error(&c).unwrap(); assert!(err <= 2.0 * E, "case {case}: {err:e}");
            if let Some(v) = &fit.residuals { let d = e.rss_error(v[s]); assert!(d < 1e-14 || e.rss() < 1e-20 && d < 1e-6, "case {case}: residual {d:e} {}", e.rss()); if e.rss_is_zero() && distinct(&x, w) == p && w.is_none() && m == p { assert_eq!(v[s], 0.0); } }
            if s == 0 { let c = fit.cov.as_ref().unwrap(); assert_eq!(c.factor, vec![1.0; q]); let d = e.inverse_error(&pairs(&c.base), |i, j| j * p + i).unwrap(); assert!(d < 16.0 * E, "case {case}: cov {d:e}"); }
        }
        checked += 1;
    }
    assert!(checked > cases / 4, "{checked}");
}
#[test]
fn numpy_fits_against_exact_solutions() { sweep_numpy::<f64>(1, 300); sweep_numpy::<C64>(2, 80); }

fn sweep_matlab<S: Scalar>(seed: u64, cases: usize) {
    let mut r = Rng(seed); let (mut full, mut low) = (0, 0);
    for case in 0..cases {
        let m = 1 + r.below(12); let n = r.below(7); let x: Vec<S> = nodes(&mut r, m); let y: Vec<S> = (0..m).map(|_| S::new(r.sym(), r.sym())).collect(); let norm = r.below(2) == 1; let rule = if r.below(2) == 0 { RankDeficient::Basic } else { RankDeficient::LowestDegree };
        let f = matlab_polyfit(&x, &y, n, norm, rule, GO).unwrap(); let dx = distinct(&x, None); if norm && dx == 1 { assert!(f.degenerate_scale && f.p.iter().all(|v| v.parts().0.is_nan())); continue; }
        let t: Vec<S> = x.iter().map(|&v| if norm { let (a, b) = v.sub(f.mu.0).parts(); S::new(a / f.mu.1, b / f.mu.1) } else { v }).collect(); assert_eq!(f.rank_deficient, dx <= n); assert_eq!(f.s.df, m.saturating_sub(n + 1)); assert!(f.precise);
        if dx > n {
            let degs: Vec<usize> = (0..=n).rev().collect(); let e = ck::solve(&ck::Problem { family: ck::Family::Power, x: &pairs(&t), y: &pairs(&y), w: &[], degrees: &degs }).unwrap(); let d = e.coef_error(&pairs(&f.p)).unwrap(); assert!(d <= 2.0 * E, "case {case}: {d:e}");
            let d = ck::check_r(&pairs(&t), n, &pairs(&f.s.r)).unwrap(); assert!(d < 16.0 * E, "case {case}: R {d:e}"); assert!((0..=n).all(|i| f.s.r[i * (n + 1) + i].parts().0 > 0.0));
            if e.rss() > 1e-18 { assert!((f.s.normr / e.rss().sqrt() - 1.0).abs() < 8.0 * E); } full += 1;
        } else { let d = ck::check_interpolates(&pairs(&t), &pairs(&y), &pairs(&f.p)); assert!(d < 16.0 * E, "case {case}: {d:e}"); assert!(f.p.iter().filter(|v| **v != S::new(0.0, 0.0)).count() <= dx); if rule == RankDeficient::LowestDegree { assert!(f.p[..n + 1 - dx].iter().all(|v| *v == S::new(0.0, 0.0))); } low += 1; }
    }
    assert!(full > cases / 4 && low > cases / 20, "{full} {low}");
}
#[test]
fn matlab_fits_against_exact_solutions() { sweep_matlab::<f64>(3, 300); sweep_matlab::<C64>(4, 80); }

fn near(a: &[f64], b: &[f64], tol: f64) { assert_eq!(a.len(), b.len()); for (i, (x, y)) in a.iter().zip(b).enumerate() { assert!((x - y).abs() <= tol * y.abs().max(1.0), "{i}: {x:e} for {y:e}"); } }
const X: [f64; 6] = [0.0, 1.0, 2.0, 3.0, 4.0, 5.0];
const Y: [f64; 6] = [0.0, 0.8, 0.9, 0.1, -0.8, -1.0];

/// The example of numpy.polyfit's documentation, and values NumPy 2.5.1 gives (black box).
#[test]
fn numpy_reference_values() {
    let o = Options::default(); let f = numpy_polyfit(&X, &Y, 1, 3, &o, GO).unwrap(); near(&f.coef, &[0.08703704, -0.81349206, 1.69312169, -0.03968254], 1e-8);
    let f = numpy_polyfit(&X, &Y, 1, 1, &o, GO).unwrap(); near(&f.coef, &[-0.30285714, 0.75714286], 1e-8); near(&f.residuals.unwrap(), &[1.49485714], 1e-8); near(&f.singular_values, &[1.35119311, 0.41746518], 1e-8); assert_eq!(f.rcond, 1.3322676295501878e-15); assert!(!f.rank_warning);
    // more coefficients than points: least norm of the scaled coefficients
    let f = numpy_polyfit(&X, &Y, 1, 7, &o, GO).unwrap(); near(&f.coef, &[-1.91046771e-04, 8.51553918e-04, 5.63990582e-03, -3.21702635e-03, -1.74163595e-01, 9.60491579e-02, 8.75031051e-01, 0.0], 1e-8); assert!(f.rank == 6 && f.rank_warning && f.residuals.is_none() && f.singular_values.len() == 6);
    // a large rcond cuts; 1 and more mean the machine precision
    let u = Some([-1.0, 1.0]); let f = |r| numpy_series_fit(Basis::Power, &X, &Y, 1, &[0, 1, 2], u, u, &Options { rcond: Some(r), ..o }, GO).unwrap().fit; near(&f(1.0).coef, &[0.22142857, 0.50071429, -0.16071429], 1e-8); assert_eq!(f(1.0).rank, 3); assert_eq!(f(0.5).rank, 1);
    // weights on the residuals; the sign doesn't matter
    let f = numpy_polyfit(&X, &Y, 1, 2, &Options { w: Some(&[-1.0, 1.0, 2.0, 1.0, 1.0, 1.0]), ..o }, GO).unwrap(); near(&f.coef, &[-0.19314672, 0.64990347, 0.22142857], 1e-8);
    // a list of degrees; a repeated one counts once
    let f = numpy_series_fit(Basis::Power, &X, &Y, 1, &[3, 1], u, u, &o, GO).unwrap().fit; near(&f.coef, &[0.0, 0.31371406, 0.0, -0.02303807], 1e-8); near(&f.singular_values, &[1.38623557, 0.27991237], 1e-8); near(&f.residuals.unwrap(), &[0.94988345], 1e-8);
    let a = numpy_series_fit(Basis::Power, &X, &Y, 1, &[1, 1], u, u, &o, GO).unwrap().fit; let sxy: f64 = X.iter().zip(&Y).map(|(a, b)| a * b).sum(); near(&a.coef, &[0.0, sxy / 55.0], 1e-15); assert_eq!(a.rank, 1); assert!(!a.rank_warning);
    // one point, two coefficients (Polynomial.fit([3], [2], 1)); the domain is widened
    let f = numpy_series_fit(Basis::Power, &[3.0], &[2.0], 1, &[0, 1], None, None, &o, GO).unwrap(); assert_eq!((f.domain, f.fit.coef.clone(), f.fit.rank, f.fit.singular_values.clone()), ([2.0, 4.0], vec![2.0, 0.0], 1, vec![1.0]));
    assert_eq!(series_eval(f.basis, &f.fit.coef, &[3.0, 9.0], f.offset, f.scale, GO).unwrap(), vec![2.0, 2.0]);
}
/// The three meanings of cov.
#[test]
fn covariance_conventions() {
    let y = [1.0, 3.0, 2.0, 5.0]; let x = &X[..4]; let get = |cov, w: Option<&[f64]>, x: &[f64], y: &[f64], n| numpy_polyfit(x, y, 1, n, &Options { cov, w, rcond: None }, GO).unwrap();
    assert_eq!(get(Cov::None, None, x, &y, 1).cov.unwrap_err(), CovError::NotAsked);
    let c = get(Cov::Unscaled, None, x, &y, 1).cov.unwrap(); near(&c.base, &[0.2, -0.3, -0.3, 0.7], 1e-15); assert_eq!(c.factor, [1.0]);
    let c = get(Cov::Scaled, None, x, &y, 1).cov.unwrap(); near(&c.base, &[0.2, -0.3, -0.3, 0.7], 1e-15); near(&c.factor, &[1.35], 1e-15);
    // all weights doubled: the scaled covariance stays, the unscaled one is divided by 4
    let w = [2.0; 4]; let c = get(Cov::Scaled, Some(&w), x, &y, 1).cov.unwrap(); near(&[c.base[3] * c.factor[0]], &[0.7 * 1.35], 1e-15); near(&[get(Cov::Unscaled, Some(&w), x, &y, 1).cov.unwrap().base[3]], &[0.7 / 4.0], 1e-15);
    // no degrees of freedom; a point of weight 0 counts as data, as in NumPy
    assert_eq!(get(Cov::Scaled, None, &x[..2], &y[..2], 1).cov.unwrap_err(), CovError::TooFewPoints); near(&get(Cov::Unscaled, None, &[1.0, 2.0], &y[..2], 1).cov.unwrap().base, &[2.0, -3.0, -3.0, 5.0], 1e-15);
    let c = get(Cov::Scaled, Some(&[1.0, 1.0, 0.0, 0.0]), x, &y, 1).cov.unwrap(); assert_eq!(c.factor, [0.0]);
    // the fit was cut
    assert_eq!(get(Cov::Unscaled, None, &[1.0; 4], &y, 1).cov.unwrap_err(), CovError::RankDeficient);
}
/// NumPy sums squares without absolute values for complex x: [1, i] gives a zero column norm and LinAlgError. The fit exists.
#[test]
fn complex_nodes_numpy_refuses() {
    let c = |a, b| C64::new(a, b); let x = [c(1.0, 0.0), c(0.0, 1.0)]; let y = [c(1.0, 0.0), c(2.0, 0.0)]; let f = numpy_polyfit(&x, &y, 1, 1, &Options { cov: Cov::Unscaled, ..Default::default() }, GO).unwrap(); // slope 1/(i-1) = -(1+i)/2
    assert_eq!(f.coef, [c(-0.5, -0.5), c(1.5, 0.5)]); let v = f.cov.unwrap().base; assert!(v[0].im == 0.0 && v[3].im == 0.0 && v[1].re == v[2].re && v[1].im == -v[2].im && (v[0].re - 1.0).abs() < 1e-15);
}
/// MathWorks' polyfit page: erf on 0:0.1:2.5, degree 6, the coefficients and the table of residuals.
#[test]
fn matlab_erf_example() {
    let erf = |x: f64| { let (mut t, mut s, mut k) = (x, x, 0.0); while t.abs() > 1e-18 { k += 1.0; t *= -x * x / k; s += t / (2.0 * k + 1.0); } s * 2.0 / std::f64::consts::PI.sqrt() };
    let x: Vec<f64> = (0..26).map(|i| i as f64 * 0.1).collect(); let y: Vec<f64> = x.iter().map(|&v| erf(v)).collect(); let f = matlab_polyfit(&x, &y, 6, false, RankDeficient::Basic, GO).unwrap();
    for (a, b) in f.p.iter().zip([0.0084, -0.0983, 0.4217, -0.7435, 0.1471, 1.1064, 0.0004]) { assert!((a - b).abs() <= 0.5001e-4, "{a} {b}"); }
    let v = polyval(&f.p, &x, (0.0, 1.0), GO).unwrap(); for (i, e) in [(0, -0.00044117), (1, 0.00060836), (5, -0.00042568), (10, 0.0003164), (15, -0.00028097)] { assert!((y[i] - v[i] - e).abs() < 0.51e-8 * 10.0, "{i}"); }
    assert_eq!(f.s.df, 19); let nr = y.iter().zip(&v).map(|(a, b)| (a - b) * (a - b)).sum::<f64>().sqrt(); assert!((f.s.normr / nr - 1.0).abs() < 1e-11);
}
/// S, mu, polyval and delta by their definitions, on a line that can be done by hand: y = 1, 3, 2, 5 at 0..3.
#[test]
fn matlab_statistics() {
    let (x, y) = (&X[..4], [1.0, 3.0, 2.0, 5.0]); let f = matlab_polyfit(x, &y, 1, false, RankDeficient::Basic, GO).unwrap(); let s = 14f64.sqrt(); near(&f.s.r, &[s, 0.0, 6.0 / s, (20.0 / 14.0f64).sqrt()], 1e-15); near(&[f.s.normr, f.s.rsquared], &[2.7f64.sqrt(), 1.0 - 2.7 / 8.75], 1e-15); assert_eq!((f.s.df, f.mu), (2, (0.0, 1.0)));
    // delta(x)^2 = (rss / df) (1 + 1/4 + (x - 1.5)^2 / 5)
    let q = [0.0, 1.5, 10.0]; let want: Vec<f64> = q.iter().map(|v| (1.35 * (1.25 + (v - 1.5) * (v - 1.5) / 5.0f64)).sqrt()).collect(); let (v, d, _, _) = f.predict(&q, GO).unwrap(); near(&v, &[1.1, 2.75, 12.1], 1e-15); near(&d, &want, 1e-15);
    let (v, d, e) = polyval_delta(&f.p, &q, &f.s.r, f.s.df, f.s.normr, f.mu, GO).unwrap(); assert!(e.iter().zip(&d).all(|(e, d)| *e < 1e-13 * d)); near(&v, &[1.1, 2.75, 12.1], 1e-15); near(&d, &want, 1e-14);
    // centred and scaled: the same fit and the same delta
    let g = matlab_polyfit(x, &y, 1, true, RankDeficient::Basic, GO).unwrap(); near(&[g.mu.0, g.mu.1], &[1.5, (5.0 / 3.0f64).sqrt()], 1e-16); near(&g.p, &[1.1 * g.mu.1, 2.75], 1e-15); let (v, d, _, _) = g.predict(&q, GO).unwrap(); near(&v, &[1.1, 2.75, 12.1], 1e-15); near(&d, &want, 1e-15); near(&polyval(&g.p, &q, g.mu, GO).unwrap(), &[1.1, 2.75, 12.1], 1e-15);
    // documented polyval values
    assert_eq!(polyval(&[3.0, 2.0, 1.0], &[5.0, 7.0, 9.0], (0.0, 1.0), GO).unwrap(), [86.0, 162.0, 262.0]); assert_eq!(polyval::<f64>(&[], &[1.0], (0.0, 1.0), GO).unwrap(), [0.0]); assert_eq!(polyval(&[1.0, 0.0], &[f64::INFINITY], (0.0, 1.0), GO).unwrap(), [f64::INFINITY]);
    // (x - 1)^20 near 1, where plain Horner has no correct digit
    let mut p = vec![1.0]; for _ in 0..12 { let mut q = p.clone(); q.push(0.0); for i in 0..p.len() { q[i + 1] -= p[i]; } p = q; } let t: f64 = 1.03125; near(&[polyval(&p, &[t], (0.0, 1.0), GO).unwrap()[0] / (t - 1.0).powi(12)], &[1.0], 1e-10);
}
/// Fewer nodes than coefficients: the conventions differ, and are both available.
#[test]
fn deficient_conventions() {
    let x = [1.0, 2.0, 4.0]; let y = [1.0, 4.0, 16.0]; let n = numpy_polyfit(&x, &y, 1, 4, &Options::default(), GO).unwrap(); let b = matlab_polyfit(&x, &y, 4, false, RankDeficient::Basic, GO).unwrap(); let l = matlab_polyfit(&x, &y, 4, false, RankDeficient::LowestDegree, GO).unwrap();
    assert!(n.coef.iter().all(|v| v.abs() > 1e-6)); assert_eq!(b.p.iter().filter(|v| **v != 0.0).count(), 3); assert!(b.p[0] != 0.0, "the first pivot is x^4"); near(&l.p, &[0.0, 0.0, 1.0, 0.0, 0.0], 1e-15); assert_eq!(b.s.perm[0], 0); assert_eq!((b.s.rows, b.s.r.len()), (3, 15));
    for p in [&n.coef, &b.p, &l.p] { near(&polyval(p, &x, (0.0, 1.0), GO).unwrap(), &y, 1e-13); } assert!(b.rank_deficient && b.s.df == 0 && b.s.normr == 0.0 && b.s.rsquared == 1.0); let (_, d, _, _) = b.predict(&[3.0], GO).unwrap(); assert!(d[0].is_nan());
    // repeated x: two nodes, a parabola wanted; the fit passes through the means
    let (x, y) = ([1.0, 1.0, 2.0, 2.0], [0.0, 2.0, 5.0, 7.0]); let b = matlab_polyfit(&x, &y, 2, false, RankDeficient::Basic, GO).unwrap(); near(&polyval(&b.p, &[1.0, 2.0], (0.0, 1.0), GO).unwrap(), &[1.0, 6.0], 1e-15); near(&[b.s.normr], &[2.0], 1e-15); assert_eq!(b.s.df, 1);
    // ill-conditioned but determined: NumPy's rule cuts, MATLAB's answer is the minimiser
    let x: Vec<f64> = (0..12).map(|i| 2000.0 + i as f64).collect(); let y: Vec<f64> = x.iter().map(|v| (v - 2005.0).powi(5)).collect(); let n = numpy_polyfit(&x, &y, 1, 5, &Options::default(), GO).unwrap(); assert!(n.rank < 6 && n.rank_warning); let f = matlab_polyfit(&x, &y, 5, false, RankDeficient::Basic, GO).unwrap(); assert!(f.ill_conditioned && f.precise);
    near(&f.p, &[1.0, -10025.0, 40200250.0, -80601501250.0, 80803005003125.0, -2005f64.powi(5)], 1e-15);
}
/// A degree whose highest coefficients are below the smallest double: the others are right (60 digits, eigenvalues of the
/// scaled Gram matrix), and the fit says that it isn't precise as a whole.
#[test]
fn underflowing_coefficients() {
    let f = numpy_polyfit(&X, &Y, 1, 5000, &Options::default(), GO).unwrap(); assert_eq!((f.rank, f.precise), (6, false));
    near(&f.coef[4997..5000], &[-0.037728346576598159, -0.21918741750985198, 1.0600039985531629], 1e-15);
}
#[test]
fn special_inputs() {
    let (nan, inf) = (f64::NAN, f64::INFINITY); let o = Options::default(); let np = |x: &[f64], y: &[f64], q, n| numpy_polyfit(x, y, q, n, &o, GO); let ml = |x: &[f64], y: &[f64], n, z| matlab_polyfit(x, y, n, z, RankDeficient::Basic, GO);
    assert_eq!(np(&[], &[], 1, 1).unwrap_err(), Error::Empty); assert_eq!(np(&X, &Y[1..], 1, 1).unwrap_err(), Error::Dimension); assert_eq!(np(&[nan, 1.0], &[1.0, 2.0], 1, 0).unwrap_err(), Error::NotFinite); assert_eq!(np(&X, &Y, 1, usize::MAX).unwrap_err(), Error::TooLarge); assert_eq!(np(&X, &Y, usize::MAX, 1).unwrap_err(), Error::TooLarge);
    assert_eq!(numpy_polyfit(&X, &Y, 1, 1, &Options { rcond: Some(nan), ..o }, GO).unwrap_err(), Error::Rcond); assert_eq!(numpy_polyfit(&X, &Y, 1, 1, &Options { w: Some(&[1.0]), ..o }, GO).unwrap_err(), Error::Dimension); assert_eq!(numpy_series_fit(Basis::Power, &X, &Y, 1, &[], None, None, &o, GO).unwrap_err(), Error::Degrees); assert_eq!(numpy_series_fit(Basis::Power, &X, &Y, 1, &[1], Some([1.0, 1.0]), None, &o, GO).unwrap_err(), Error::Domain);
    // a NaN spoils its own right-hand side only
    let f = np(&[0.0, 1.0, 2.0], &[nan, 1.0, 2.0, 1.0, 3.0, 5.0], 2, 1).unwrap(); assert!(f.coef[0].is_nan() && f.coef[1].is_nan()); near(&f.coef[2..], &[2.0, 1.0], 1e-15); let r = f.residuals.unwrap(); assert!(r[0].is_nan() && r[1].abs() < 1e-30);
    for (x, y) in [([nan, 1.0, 2.0], [1.0; 3]), ([0.0, 1.0, 2.0], [1.0, nan, 1.0]), ([0.0, inf, 2.0], [1.0; 3])] { let f = ml(&x, &y, 1, false).unwrap(); assert!(f.p.iter().all(|v| v.is_nan()) && f.s.normr.is_nan() && f.s.rsquared.is_nan() && f.s.df == 1); }
    // no right-hand sides, degree 0, all weights 0, all x = 0, a single point
    assert!(np(&X, &[], 0, 2).unwrap().coef.is_empty()); let f = numpy_polyfit(&[1.0, 2.0, 7.0], &[1.0, 2.0, 6.0], 1, 0, &Options { w: Some(&[1.0, 1.0, 2.0]), ..o }, GO).unwrap(); near(&f.coef, &[4.5], 1e-16); let f = numpy_polyfit(&X, &Y, 1, 2, &Options { w: Some(&[0.0; 6]), ..o }, GO).unwrap(); assert_eq!((f.coef, f.rank), (vec![0.0; 3], 0));
    let f = np(&[0.0; 3], &[1.0, 2.0, 3.0], 1, 1).unwrap(); near(&f.coef, &[0.0, 2.0], 1e-15); assert_eq!(f.rank, 1); let f = ml(&[3.0], &[2.0], 0, false).unwrap(); assert_eq!((f.p.clone(), f.s.df, f.s.normr), (vec![2.0], 0, 0.0)); assert!(f.s.rsquared.is_nan() && f.predict(&[3.0], GO).unwrap().1[0] == inf); let f = ml(&[3.0], &[2.0], 1, true).unwrap(); assert!(f.degenerate_scale && f.p[0].is_nan() && f.mu == (3.0, 0.0));
    // constant y: rsquared is 0/0; exactly as many points as coefficients: residual 0
    assert!(ml(&X, &[2.0; 6], 1, false).unwrap().s.rsquared.is_nan()); let f = ml(&X, &Y, 5, false).unwrap(); assert!(f.s.df == 0 && f.s.normr == 0.0 && f.s.rsquared == 1.0); near(&polyval(&f.p, &X, f.mu, GO).unwrap(), &Y, 1e-14);
    // the ends of the range
    let big: Vec<f64> = X.iter().map(|v| (v + 1.0) * 1e300).collect(); assert_eq!(np(&big, &Y, 1, 2).unwrap().rank, 3); assert_eq!(ml(&big, &Y, 2, false).unwrap_err(), Error::Range); let f = ml(&big, &Y, 2, true).unwrap(); assert!(f.precise && f.mu.1.is_finite()); let g = ml(&X, &Y, 2, true).unwrap(); near(&f.p, &g.p, 1e-14);
    let tiny: Vec<f64> = X.iter().map(|v| v * 5e-324).collect(); near(&[polyval(&np(&tiny, &Y, 1, 0).unwrap().coef, &[0.0], (0.0, 1.0), GO).unwrap()[0]], &[0.0], 1e-15); assert_eq!(np(&tiny, &Y, 1, 1).unwrap_err(), Error::Range); let yb: Vec<f64> = Y.iter().map(|v| v * 1.7e308).collect(); let f = np(&X, &yb, 1, 1).unwrap(); near(&f.coef.iter().map(|v| v / 1.7e308).collect::<Vec<_>>(), &[-0.30285714, 0.75714286], 1e-8);
    // cancelled
    assert_eq!(numpy_polyfit(&X, &Y, 1, 2, &o, &|| true).unwrap_err(), Error::Cancelled); assert_eq!(matlab_polyfit(&X, &Y, 2, false, RankDeficient::Basic, &|| true).unwrap_err(), Error::Cancelled); let left = std::cell::Cell::new(0); let mut stops = 0; for k in 0..40 { left.set(k); let c = || { let v = left.get(); if v == 0 { true } else { left.set(v - 1); false } }; match numpy_polyfit(&X, &Y, 1, 7, &Options { cov: Cov::Unscaled, ..o }, &c) { Err(e) => { assert_eq!(e, Error::Cancelled); stops += 1; } Ok(_) => break } } assert!(stops > 0);
}
/// Section 2 and 3 of Brubeck, Nakatsukasa and Trefethen: 1/(1+25x^2) in Chebyshev points, sign(x) on two intervals.
#[test]
fn vandermonde_with_arnoldi() {
    let runge = |x: f64| 1.0 / (1.0 + 25.0 * x * x); let s: Vec<f64> = (0..1000).map(|i| -1.0 + 2.0 * i as f64 / 999.0).collect();
    for (n, tol) in [(80usize, 1e-6), (200, 4e-15)] { let x: Vec<f64> = (0..=n).map(|j| (std::f64::consts::PI * j as f64 / n as f64).cos()).collect(); let y: Vec<f64> = x.iter().map(|&v| runge(v)).collect(); let f = orth_fit(&x, &y, None, n, GO).unwrap(); assert_eq!((f.degree, f.norm_residual), (n, 0.0)); let (v, e) = f.eval(&s, GO).unwrap(); let worst = v.iter().zip(&s).map(|(a, &b)| (a - runge(b)).abs()).fold(0.0, f64::max); assert!(worst < tol, "{n}: {worst:e}"); assert!(e.iter().all(|v| *v < 1e-12)); }
    let x: Vec<f64> = (0..1000).map(|i| if i < 500 { -1.0 + i as f64 / 499.0 * 2.0 / 3.0 } else { 1.0 / 3.0 + (i - 500) as f64 / 499.0 * 2.0 / 3.0 }).collect(); let y: Vec<f64> = x.iter().map(|v| v.signum()).collect(); let f = orth_fit(&x, &y, None, 180, GO).unwrap(); let (v, _) = f.eval(&x, GO).unwrap(); assert!(v.iter().zip(&y).all(|(a, b)| (a - b).abs() < 1e-13));
    // Fourier extension's nodes: half of the unit circle, powers of z; the fit of z^7 is z^7
    let c: Vec<C64> = (0..300).map(|i| { let t = std::f64::consts::FRAC_PI_2 * (-1.0 + 2.0 * i as f64 / 299.0); C64::new(t.cos(), t.sin()) }).collect(); let y: Vec<C64> = c.iter().map(|z| (0..7).fold(C64::new(1.0, 0.0), |s, _| s.mul(*z))).collect(); let f = orth_fit(&c, &y, None, 40, GO).unwrap(); let (v, _) = f.eval(&c, GO).unwrap(); assert!(v.iter().zip(&y).all(|(a, b)| a.sub(*b).size() < 1e-14));
}
/// R 4 (black box): poly(c(1,2,3,5,8,13), 3), its coefs, predict at 0 and 4, and coef(lm(y ~ poly(x, 3))).
#[test]
fn r_reference_values() {
    let f = r_poly(&[1.0, 2.0, 3.0, 5.0, 8.0, 13.0], 3, GO).unwrap(); near(&f.alpha, &[5.333333333333333, 8.673245614035089, 6.697401068160052], 4e-15); near(&f.norm2, &[1.0, 6.0, 101.33333333333334, 1169.3289473684217, 7842.757924585630], 4e-15);
    near(&f.z, &[-0.430473016046139245, -0.331133089266260894, -0.231793162486382653, -0.033113308926626103, 0.264906471413008660, 0.761606105312400139, 0.47848006325845277, 0.15660746742757531, -0.10677781870061961, -0.45808646184896479, -0.54639460380136906, 0.47617135366492558, -0.48798664161104410, 0.15028282832021106, 0.45648164666958402, 0.34367203719644041, -0.62229283529143153, 0.15984296471623996], 1e-15);
    let (v, e) = f.predict(&[0.0, 4.0], GO).unwrap(); assert!(e.iter().all(|v| *v < 1e-14)); near(&v, &[-0.52981294282601743, -0.13245323570650433, 0.85883996879201119, -0.31167579512613303, -1.52607794026761723, 0.49836099058051464], 2e-15); near(&f.lm(&[2.0, 1.0, 4.0, 3.0, 7.0, 9.0], GO).unwrap(), &[4.33333333333333481, 6.49020854961871319, -0.22702311003014533, -0.88621092122808254], 5e-15);
    assert_eq!(r_poly(&[1.0, 1.0, 2.0], 2, GO).unwrap_err(), Error::Degrees); assert_eq!(r_poly(&X, 0, GO).unwrap_err(), Error::Degrees);
}

/// Nodes of weight 0 don't count: without them the results are the same bits, for the same rcond and domain. (NumPy's rule itself takes len(x) into the default rcond, m - p and the number of singular values.)
#[test]
fn weight_zero_is_absence() {
    let mut r = Rng(99);
    fn go<S: Scalar>(r: &mut Rng, case: usize) {
        let m = 2 + r.below(12); let n = r.below(8); let x: Vec<S> = nodes(r, m); let y: Vec<S> = (0..m).map(|_| S::new(r.sym(), r.sym())).collect(); let w: Vec<f64> = (0..m).map(|_| r.sym()).collect(); let (b, _) = ALL[r.below(6)]; let bits = |v: &[S]| -> Vec<(u64, u64)> { v.iter().map(|v| (v.parts().0.to_bits(), v.parts().1.to_bits())).collect() }; let fb = |v: &[f64]| -> Vec<u64> { v.iter().map(|v| v.to_bits()).collect() };
        let (mut x2, mut y2, mut w2) = (x.clone(), y.clone(), w.clone()); for _ in 0..1 + r.below(4) { let at = r.below(x2.len() + 1); let far = [1e300, 9.969209968386869e36, -1e-300, 0.0, 7.0][r.below(5)]; x2.insert(at, S::new(far, if r.below(2) == 0 { far } else { 0.0 })); y2.insert(at, S::new(far, 1.0)); w2.insert(at, if r.below(2) == 0 { 0.0 } else { -0.0 }); }
        let u = Some([S::new(-1.0, 0.0), S::new(1.0, 0.0)]); let degs: Vec<usize> = (0..=n).filter(|&d| d == n || r.below(4) > 0).collect(); let fit = |x: &[S], y: &[S], w: &[f64]| numpy_series_fit(b, x, y, 1, &degs, u, u, &Options { rcond: Some(1e-13), w: Some(w), cov: Cov::Unscaled }, GO).unwrap().fit;
        let (f, g) = (fit(&x, &y, &w), fit(&x2, &y2, &w2)); assert_eq!(bits(&f.coef), bits(&g.coef), "case {case}"); assert_eq!(fb(&f.coef_error), fb(&g.coef_error)); assert_eq!((f.rank, f.precise), (g.rank, g.precise)); let k = f.singular_values.len(); assert_eq!(fb(&f.singular_values), fb(&g.singular_values[..k])); assert!(g.singular_values[k..].iter().all(|v| *v == 0.0));
        if let (Ok(a), Ok(b)) = (&f.cov, &g.cov) { assert_eq!(bits(&a.base), bits(&b.base)); } if let (Some(a), Some(b)) = (&f.residuals, &g.residuals) { assert_eq!(fb(a), fb(b)); }
        let (f, g) = (orth_fit(&x, &y, Some(&w), n, GO).unwrap(), orth_fit(&x2, &y2, Some(&w2), n, GO).unwrap()); assert_eq!((f.degree, f.precise, f.norm_residual.to_bits()), (g.degree, g.precise, g.norm_residual.to_bits())); let q = [x[0], S::new(0.3, 0.1)]; let (a, b) = (f.eval(&q, GO).unwrap(), g.eval(&q, GO).unwrap()); assert_eq!((bits(&a.0), fb(&a.1)), (bits(&b.0), fb(&b.1)));
    }
    for case in 0..400 { go::<f64>(&mut r, case); go::<C64>(&mut r, case); }
    // netCDF's fill value
    let f = numpy_polyfit(&[0.0, 1.0, 2.0, 3.0, 9.969209968386869e36], &[1.0, 3.0, 5.0, 7.0, 0.0], 1, 1, &Options { w: Some(&[1.0, 1.0, 1.0, 1.0, 0.0]), ..Options::default() }, GO).unwrap(); assert_eq!((f.coef, f.rank, f.precise), (vec![2.0, 1.0], 2, true));
    // a small weight instead of 0: still two well-separated nodes near 0 for the basis
    let f = numpy_polyfit(&[1.0, 2.0, 1e30], &[3.0, 5.0, 0.0], 1, 1, &Options { w: Some(&[1.0, 1.0, 1e-300]), ..Options::default() }, GO).unwrap(); assert!(f.rank == 2 && f.precise); near(&f.coef, &[2.0, 1.0], 1e-15);
}
/// Nodes that merge in double-double, and weights that vanish in it: solved in longer arithmetic, or marked.
#[test]
fn nearly_coincident_nodes() {
    let (x, y) = ([0.0, 1e-30, 1.0], [0.0, 1.0, 0.0]); let f = orth_fit(&x, &y, None, 2, GO).unwrap(); let (v, e) = f.eval(&x, GO).unwrap(); assert!(f.precise && f.degree == 2 && f.norm_residual == 0.0); assert_eq!(v, y); assert!(e.iter().all(|e| *e < 1e-15));
    let w = [1.0, 1.0, 1e-28, 1e-28]; let f = orth_fit(&[0.0, 1.0, 2.0, 3.0], &[1.0, 4.0, 15.0, 40.0], Some(&w), 3, GO).unwrap(); let (v, e) = f.eval(&[2.0, 3.0], GO).unwrap(); assert!(f.precise && v == [15.0, 40.0] && e.iter().all(|e| *e < 1e-13), "{v:?} {e:?}");
    for rule in [RankDeficient::Basic, RankDeficient::LowestDegree] { let f = matlab_polyfit(&x, &y, 2, false, rule, GO).unwrap(); assert!(f.precise && !f.rank_deficient && f.ill_conditioned && f.s.normr == 0.0); near(&f.p, &[-1e30, 1e30, 0.0], 1e-15); let (v, _, e, _) = f.predict(&x, GO).unwrap(); assert_eq!(v, y); assert!(e.iter().all(|e| *e < 1e-15)); }
    let f = numpy_polyfit(&x, &y, 1, 2, &Options { rcond: Some(1e-300), cov: Cov::Unscaled, ..Options::default() }, GO).unwrap(); assert!(f.precise && f.rank == 3); near(&f.coef, &[-1e30, 1e30, 0.0], 1e-15);
    // the default cut makes it rank 2: the exact answer has a column direction left out
    let f = numpy_polyfit(&x, &y, 1, 2, &Options::default(), GO).unwrap(); assert!(f.precise && f.rank == 2); near(&f.coef, &[-0.25, -0.25, 0.5], 1e-15);
    let f = matlab_polyfit(&[0.0, 5e-324, 1.0], &[0.0, 1.0, 0.0], 2, false, RankDeficient::Basic, GO); assert_eq!(f.unwrap_err(), Error::Range); assert_eq!(r_poly(&x, 2, GO).unwrap_err(), Error::TooClose);
    // too much for the longer arithmetic: no digits are claimed
    let mut x: Vec<f64> = (0..3000).map(|i| i as f64 / 3000.0).collect(); x[1] = 1e-40; let y: Vec<f64> = (0..3000).map(|i| (i % 7) as f64).collect(); let mut w = vec![1e-40; 3000]; for w in w.iter_mut().take(30) { *w = 1.0; }
    let f = orth_fit(&x, &y, Some(&w), 80, GO).unwrap(); let e = f.eval(&x[..5], GO).unwrap().1; assert!(!f.precise && e.iter().all(|e| *e == f64::INFINITY) || f.degree == 80, "{f:?} {e:?}");
}
/// High degrees whose coefficients are ordinary numbers; coefficients that underflow; numbers near the top of the range.
#[test]
fn ends_of_the_range() {
    let never = Options::default(); let f = numpy_polyfit(&[-1.0, 0.0, 1.0], &[1.0; 3], 1, 1000, &never, GO).unwrap(); assert!(f.rank == 3 && f.precise && (f.coef[1000] - 1.0).abs() < 1e-15);
    for n in [997, 1500, 4000] { let f = numpy_polyfit(&[1.0], &[1.0], 1, n, &never, GO).unwrap(); near(&f.coef, &vec![1.0 / (n + 1) as f64; n + 1], 1e-15); let f = matlab_polyfit(&[1.0], &[1.0], n, false, RankDeficient::Basic, GO).unwrap(); assert!(f.p[0] == 1.0 && f.p[1..].iter().all(|v| *v == 0.0)); }
    let f = matlab_polyfit(&[-1.0, 0.0, 1.0], &[1.0; 3], 500, false, RankDeficient::Basic, GO).unwrap(); assert!(f.precise && f.s.normr == 0.0); near(&polyval(&f.p, &[-1.0, 0.0, 1.0], f.mu, GO).unwrap(), &[1.0; 3], 1e-14);
    let x: Vec<f64> = (0..400).map(|i| 2.0 * i as f64 / 399.0 - 1.0).collect(); let y: Vec<f64> = (0..400).map(|i| (i % 7) as f64).collect(); let f = matlab_polyfit(&x, &y, 330, false, RankDeficient::Basic, GO).unwrap(); assert!(f.p.iter().all(|v| v.is_finite()) && f.s.normr.is_finite() && f.ill_conditioned && !f.precise); // (equispaced nodes: the orthogonal polynomials themselves are too ill-conditioned at this degree, which the estimates say)
    // y = (x / 1e200)^2: the leading coefficient, 1e-400, is no double
    let (x, y) = ([1e200, 2e200, 3e200, 4e200], [1.0, 4.0, 9.0, 16.0]); let f = numpy_polyfit(&x, &y, 1, 2, &never, GO).unwrap(); assert!(!f.precise && f.coef[0] == 0.0 && f.coef_error[0] > 0.0); near(&f.residuals.unwrap(), &[354.0], 1e-12);
    let x: Vec<f64> = (0..40).map(|i| 1e15 * i as f64 / 39.0).collect(); let y: Vec<f64> = (0..40).map(|i| (i % 7 + i) as f64).collect(); let f = numpy_polyfit(&x, &y, 1, 22, &Options { rcond: Some(1e-20), ..never }, GO).unwrap(); assert!(!f.precise && f.coef_error[0] > 0.0 && f.residuals.unwrap()[0] > 1e6);
    near(&series_eval(Basis::Power, &[1e301], &[0.5], 0.0, 1.0, GO).unwrap(), &[1e301], 1e-15); near(&series_eval(Basis::Chebyshev, &[1e307, 1e307], &[0.5], 0.0, 1.0, GO).unwrap(), &[1.5e307], 1e-15);
    let f = orth_fit(&X, &X, None, 1, GO).unwrap(); let (v, e) = f.eval(&[1e305], GO).unwrap(); near(&v, &[1e305], 1e-15); assert!(e[0] < 1e292); let f = matlab_polyfit(&X, &X, 1, false, RankDeficient::Basic, GO).unwrap(); near(&f.predict(&[1e305], GO).unwrap().0, &[1e305], 1e-15);
    // a residual sum beyond the range is infinite, as NumPy's
    let f = numpy_polyfit(&[0.0, 1.0, 2.0], &[1e200, 0.0, 0.0], 1, 1, &never, GO).unwrap(); assert!(f.precise && f.residuals == Some(vec![f64::INFINITY]));
}
/// Values of fits with fewer distinct nodes than coefficients, at nodes where p itself, rounded, has no digits.
#[test]
fn deficient_values_from_unrounded_coefficients() {
    let x: Vec<f64> = (0..6).map(|i| 1e5 + 0.09 * i as f64).collect(); let y = [1.0, 2.0, 4.0, 3.0, 5.0, 1.0]; let f = matlab_polyfit(&x, &y, 6, false, RankDeficient::LowestDegree, GO).unwrap(); assert!(f.precise && f.rank_deficient); let (v, d, e, _) = f.predict(&x, GO).unwrap(); near(&v, &y, 1e-14); assert!(d.iter().all(|d| d.is_nan()) && e.iter().all(|e| *e < 1e-13));
    let x: Vec<f64> = (0..11).map(|i| 1e5 + 0.09 * i as f64).collect(); let y: Vec<f64> = (0..11).map(|i| (i * i % 5) as f64).collect(); let f = matlab_polyfit(&x, &y, 16, false, RankDeficient::Basic, GO).unwrap(); assert!(f.precise && f.s.rows == 11 && f.s.normr == 0.0); near(&f.predict(&x, GO).unwrap().0, &y, 1e-13);
}
/// delta for complex nodes doesn't change when all nodes are moved (Q*Q - I isn't real then, and its size depends on the place); without a move it agrees with the one from S.R.
#[test]
fn delta_for_complex_nodes() {
    let mut r = Rng(77);
    for case in 0..400 {
        let n = 2 + case % 6; let z = |r: &mut Rng| (r.below(41) as f64 - 20.0, r.below(41) as f64 - 20.0); let at: Vec<(f64, f64)> = (0..n + 6).map(|_| z(&mut r)).collect(); let y: Vec<C64> = at.iter().map(|_| C64::new(r.sym(), r.sym())).collect(); let q = [at[0], z(&mut r), (31.0, -7.0)];
        let go = |c: (f64, f64)| { let t = |v: &[(f64, f64)]| v.iter().map(|v| C64::new(v.0 + c.0, v.1 + c.1)).collect::<Vec<C64>>(); let f = matlab_polyfit(&t(&at), &y, n, false, RankDeficient::Basic, GO).unwrap(); let (_, d, _, e) = f.predict(&t(&q), GO).unwrap(); assert!((0..3).all(|i| e[i] < 1e-14 * d[i])); (d, polyval_delta(&f.p, &t(&q), &f.s.r, f.s.df, f.s.normr, f.mu, GO).unwrap()) };
        let (d, (_, d2, e2)) = go((0.0, 0.0)); for i in 0..3 { assert!((d[i] - d2[i]).abs() <= e2[i] + 1e-14 * d[i]); } for c in [(300.0, 20.0), (1900.0, -1000.0), (0.0, 1e5)] { near(&go(c).0, &d, 4e-15); }
    }
}
/// Nodes at and next to all roots of B_2 or B_3, where that basis function is small at every node, and lists of degrees with it: against exact solutions. (Round 2 of this pack: coefficients wrong in the third digit, estimates of 2^-53, `precise`.)
#[test]
fn basis_function_small_at_every_node() {
    let mut r = Rng(5); let (mut list, mut cov, mut hard) = (0, 0, 0); let u = [-1.0, 1.0];
    for case in 0..1000 {
        let (b, f) = ALL[1 + r.below(5)]; let s = |v: f64| v.sqrt(); let two: [f64; 2] = match b { Basis::Chebyshev | Basis::Hermite => [-s(0.5), s(0.5)], Basis::Legendre => [-1.0 / s(3.0), 1.0 / s(3.0)], Basis::Laguerre => [2.0 - s(2.0), 2.0 + s(2.0)], _ => [-1.0, 1.0] };
        let three: [f64; 3] = match b { Basis::Chebyshev => [-s(0.75), 0.0, s(0.75)], Basis::Legendre => [-s(0.6), 0.0, s(0.6)], Basis::Hermite => [-s(1.5), 0.0, s(1.5)], Basis::HermiteE => [-s(3.0), 0.0, s(3.0)], _ => [0.41577455678347908, 2.29428036027904172, 6.28994508293747920] };
        let deg = if b != Basis::Laguerre && r.below(3) > 0 { 2 } else { 3 }; let roots: &[f64] = if deg == 2 { &two } else { &three }; let step = [0.0, 1.0, 16.0, 1000.0, 1e7][r.below(5)] * E;
        let m = roots.len() + r.below(5); let x: Vec<f64> = (0..m).map(|i| roots[i % roots.len()] + step * [0.0, 1.0, 1.0, -3.0][r.below(4)]).collect(); let y: Vec<f64> = (0..m).map(|_| r.sym()).collect();
        let lists: [&[usize]; 9] = [&[2], &[1, 2], &[0, 2], &[2, 3], &[1, 2, 3], &[3], &[1, 3], &[0, 1, 3], &[0, 1, 2]]; let degs = lists[r.below(9)]; let (p, top) = (degs.len(), degs[degs.len() - 1]); let w: Vec<f64> = (0..m).map(|_| 0.5 + r.unit()).collect();
        let fit = numpy_series_fit(b, &x, &y, 1, degs, Some(u), Some(u), &Options { w: Some(&w), cov: Cov::Unscaled, ..Options::default() }, GO).unwrap().fit; let e = match ck::solve(&ck::Problem { family: f, x: &pairs(&x), y: &pairs(&y), w: &w, degrees: degs }) { Some(e) => e, None => { assert!(fit.rank < p, "case {case}"); continue; } }; if fit.rank < p { continue; }
        assert!(fit.precise, "case {case}"); let c: Vec<_> = degs.iter().map(|&d| (fit.coef[d], 0.0)).collect(); let d = e.coef_error(&c).unwrap(); assert!(d <= 1.0 * E, "case {case}: {b:?} {degs:?} {x:?}: {d:e}"); list += (p <= top) as usize;
        for (i, &d) in degs.iter().enumerate() { let v = e.coefficient(i).0; assert!((fit.coef[d] - v).abs() <= fit.coef_error[d] + E * v.abs(), "case {case}"); } hard += (fit.singular_values[p - 1] < 1e-12 * fit.singular_values[0]) as usize;
        let d = e.inverse_error(&pairs(&fit.cov.unwrap().base), |i, j| j * p + i).unwrap(); assert!(d < 16.0 * E, "case {case}: cov {d:e}"); cov += 1;
    }
    assert!(list > 450 && cov > 600 && hard > 12, "{list} {cov} {hard}");
    // a hard case, in numpy.polynomial's default domain
    let f = numpy_series_fit(Basis::HermiteE, &[-12.666642450472043, -11.27237732365109], &[1.683631792235523, -1.4710045860565588], 1, &[1, 2], None, None, &Options::default(), GO).unwrap().fit; assert!(f.precise); near(&f.coef, &[0.0, -59849237907274.234, -8.423031423050041e27], 1e-15);
    // too many nodes for the long arithmetic: no digits are claimed that aren't there
    let m = 1_500_000; let x: Vec<f64> = (0..m).map(|i| if i % 2 == 0 { -1.0000000000000036 } else { 0.9999999999999964 }).collect(); let y: Vec<f64> = (0..m).map(|i| if i % 2 == 0 { 0.3 } else { -0.7 }).collect(); let o = Options { rcond: Some(1e-17), ..Options::default() };
    let f = numpy_series_fit(Basis::HermiteE, &x, &y, 1, &[1, 2], Some(u), Some(u), &o, GO).unwrap().fit; assert!(!f.precise); for (d, v) in [(1, 112589990684262.89), (2, 1.5845632502853007e28)] { let e = (f.coef[d] - v).abs(); assert!(e <= f.coef_error[d], "{d}: {e:e} {:e}", f.coef_error[d]); }
}
/// The covariance with weights whose squares leave the range of doubles: base times factor is what it is for ordinary weights.
#[test]
fn covariance_for_huge_and_tiny_weights() {
    let x = [0.0, 1.0, 2.0, 4.0]; let y = [1.0, 3.0, 2.0, 5.0]; let full = |f: &NumpyFit<f64>| -> Vec<f64> { let c = f.cov.as_ref().unwrap(); c.base.iter().map(|v| v * c.factor[0]).collect() };
    let one = |w: f64| numpy_polyfit(&x, &y, 1, 1, &Options { w: Some(&[w, w / 2.0, -w, w]), cov: Cov::Scaled, ..Options::default() }, GO).unwrap(); let want = one(1.0);
    for w in [1e100, 1e155, 1.7e308, 1e-100, 1e-160, 1e-300] { let f = one(w); near(&f.coef, &want.coef, 1e-15); near(&full(&f), &full(&want), 1e-15); let r = f.residuals.unwrap()[0]; let s = want.residuals.as_ref().unwrap()[0] * w * w; assert!(r == s || (r / s - 1.0).abs() < 1e-14, "{r:e} {s:e}"); }
}
/// Many nodes with few distinct values: the rounding errors of a plain sum are then all equal and add up like m. S.R, the covariance, singular values, `norm2`, and delta far from the data, where its error estimate has to cover that. (The third version fails on each.)
#[test]
fn many_repeated_nodes() {
    let m = 100_000; let x: Vec<f64> = (0..m).map(|i| (i % 24) as f64).collect(); let y: Vec<f64> = (0..m).map(|i| (i % 2) as f64).collect(); let o = Options { cov: Cov::Unscaled, ..Options::default() };
    let f = matlab_polyfit(&x, &y, 0, false, RankDeficient::Basic, GO).unwrap(); near(&f.s.r, &[(m as f64).sqrt()], 2.0 * E); let f = numpy_polyfit(&x, &y, 1, 0, &o, GO).unwrap(); near(&[f.cov.unwrap().base[0] * m as f64, f.singular_values[0]], &[1.0, 1.0], 4.0 * E);
    // the exact values come from integer moments and fractions (outside this test)
    let m = 240_000; let x: Vec<f64> = (0..m).map(|i| (i % 24) as f64).collect(); let y: Vec<f64> = (0..m).map(|i| (i * 7919 % 101) as f64).collect(); let f = matlab_polyfit(&x, &y, 3, false, RankDeficient::Basic, GO).unwrap(); let want = 57.983837302377261;
    let see = |what: &str, d: f64, e: f64, want: f64| { assert!((d - want).abs() <= e && e < 1e-13 * want, "{what}: {d:?} for {want:?}, estimate {e:e}"); };
    let (_, d, _, e) = f.predict(&[72.0], GO).unwrap(); see("predict", d[0], e[0], want); let (_, d, e) = polyval_delta(&f.p, &[72.0], &f.s.r, f.s.df, f.s.normr, f.mu, GO).unwrap(); see("polyval_delta", d[0], e[0], want);
    // two values: a line through the means of the two groups, everything in integers until the end
    let m = 1_000_001usize; let x: Vec<f64> = (0..m).map(|i| (i % 2) as f64).collect(); let y: Vec<u64> = (0..m).map(|i| (i * 7919 % 101) as u64).collect(); let (n, mut s, mut q) = ([m.div_ceil(2) as u64, m as u64 / 2], [0u64; 2], [0u64; 2]); for (i, v) in y.iter().enumerate() { s[i % 2] += v; q[i % 2] += v * v; }
    let rest = |g: usize| (n[g] * q[g] - s[g] * s[g]) as f64 / n[g] as f64; let want = |t: f64| ((rest(0) + rest(1)) / (m - 2) as f64 * (1.0 + (1.0 - t) * (1.0 - t) / n[0] as f64 + t * t / n[1] as f64)).sqrt(); let y: Vec<f64> = y.into_iter().map(|v| v as f64).collect();
    let f = matlab_polyfit(&x, &y, 1, false, RankDeficient::Basic, GO).unwrap(); let at = [0.5, 11.0, 10001.0, 1e8]; let (_, d, _, e) = f.predict(&at, GO).unwrap(); let (_, d2, e2) = polyval_delta(&f.p, &at, &f.s.r, f.s.df, f.s.normr, f.mu, GO).unwrap(); for (i, &t) in at.iter().enumerate() { see("predict, two values", d[i], e[i], want(t)); see("polyval_delta, two values", d2[i], e2[i], want(t)); }
    let f = r_poly(&x, 1, GO).unwrap(); let norm2 = (n[0] * n[1]) as f64 / m as f64; near(&f.norm2, &[1.0, m as f64, norm2], 8.0 * E); let (v, e) = f.predict(&[0.25], GO).unwrap(); let want = (0.25 - n[1] as f64 / m as f64) / norm2.sqrt(); assert!((v[0] - want).abs() <= e[0] + 2.0 * E * want.abs() && e[0] < 1e-14 * want.abs(), "r_poly: {} for {want}, {:e}", v[0], e[0]);
}
/// Coefficients that are exactly 0 in long arithmetic: what comes back is within its estimate. (The third version gives 1.96e-296 with the estimate 4.4e-312.)
#[test]
fn exact_zeros_in_long_arithmetic() {
    for x in [vec![1.0, 1e-15, 1.0, 2.0, 1.0, 1e-30, 0.0, 0.0], vec![1.0, 1e-30, 2.0, 1.0, 2.0, 1e-30, 0.0, 1e-15], vec![1e-15, 1.0, 1e-30, 2.0, 0.0, 1.0]] {
        for scale in [1.0, 1e250] { let y = vec![0.1 * scale; x.len()]; let f = matlab_polyfit(&x, &y, 4, false, RankDeficient::LowestDegree, GO).unwrap(); assert!(f.precise); near(&f.p[4..], &y[..1], E); for i in 0..4 { assert!(f.p[i].abs() <= f.coef_error[i], "{x:?} {i}: {:e} {:e}", f.p[i], f.coef_error[i]); }
            let (_, d, _, e) = f.predict(&[3.0, 1e10], GO).unwrap(); for (d, e) in d.iter().zip(&e) { assert!(d <= e, "{x:?}: delta {d:e} {e:e}"); } }
    }
}
/// v 2^e, exactly
#[derive(Clone)]
struct Dyadic(ck::int::Int, i64);
impl Dyadic {
    fn of(v: f64) -> Dyadic { let (m, e) = ck::int::split(v); Dyadic(ck::int::Int::of(m), e) }
    fn add(&self, o: &Dyadic) -> Dyadic { let e = self.1.min(o.1); Dyadic(self.0.shl((self.1 - e) as usize).add(&o.0.shl((o.1 - e) as usize)), e) }
    fn mul(&self, o: &Dyadic) -> Dyadic { Dyadic(self.0.mul(&o.0), self.1 + o.1) }
    fn sub(&self, o: &Dyadic) -> Dyadic { self.add(&Dyadic(o.0.neg(), o.1)) }
    fn over(&self, o: &Dyadic) -> f64 { self.0.ratio(&o.0, self.1 - o.1) }
}
/// Three distinct real nodes t with means s/v of the y and total weights v: numerators and the common denominator of the interpolating polynomial of degree n >= 3 with the least sum of (norm of column j * c_j)^2, the squares of these norms being d2.
fn least_norm_through_three(t: &[Dyadic], s: &[Dyadic], v: &[Dyadic], d2: &[Dyadic]) -> (Vec<Dyadic>, Dyadic) {
    // c_j = P_j sum_b t_b^j u_b with P_j = product of the other d2 and G u = s/v, G_ab = sum_j P_j (t_a t_b)^j: everything by Cramer's rule, each row times v_a
    let one = Dyadic::of(1.0); let p = d2.len(); let rest: Vec<Dyadic> = (0..p).map(|j| (0..p).filter(|&i| i != j).fold(one.clone(), |a, i| a.mul(&d2[i]))).collect(); let power = |b: usize, j: usize| (0..j).fold(one.clone(), |a, _| a.mul(&t[b]));
    let g: Vec<Vec<Dyadic>> = (0..3).map(|a| (0..3).map(|b| (0..p).fold(Dyadic::of(0.0), |q, j| q.add(&rest[j].mul(&power(a, j)).mul(&power(b, j)))).mul(&v[a])).collect()).collect();
    let det = |m: &[Vec<Dyadic>]| { let two = |a: usize, b: usize| m[1][a].mul(&m[2][b]).sub(&m[1][b].mul(&m[2][a])); m[0][0].mul(&two(1, 2)).sub(&m[0][1].mul(&two(0, 2))).add(&m[0][2].mul(&two(0, 1))) };
    let u: Vec<Dyadic> = (0..3).map(|b| { let mut m = g.clone(); for a in 0..3 { m[a][b] = s[a].clone(); } det(&m) }).collect(); ((0..p).map(|j| (0..3).fold(Dyadic::of(0.0), |q, b| q.add(&power(b, j).mul(&u[b]))).mul(&rest[j])).collect(), det(&g))
}
/// Cut fits with groups of close nodes: the error of the orthogonal polynomials at the nodes is part of the estimate. One hard case, and a family of spacings. (The fourth version is up to 1e11 times above the estimate, at `precise` = true.)
#[test]
fn cut_fits_with_close_nodes() {
    let mut r = Rng(99); let (mut bad, mut worst, mut flagged) = (Vec::new(), 0.0f64, 0);
    let mut see = |name: String, x: [f64; 4], y: [f64; 4], w: [f64; 4], n: usize, rcond: Option<f64>| {
        assert!(x[2] == x[3] && x[0] != x[1] && x[1] != x[2]); let d = |v: f64| Dyadic::of(v); let w2: Vec<Dyadic> = w.iter().map(|&v| d(v).mul(&d(v))).collect(); let t: Vec<Dyadic> = x[..3].iter().map(|&v| d(v)).collect(); let wy: Vec<Dyadic> = (0..4).map(|i| w2[i].mul(&d(y[i]))).collect();
        let d2: Vec<Dyadic> = (0..=n).map(|j| (0..4).fold(d(0.0), |a, i| a.add(&(0..2 * j).fold(w2[i].clone(), |a, _| a.mul(&t[i.min(2)]))))).collect(); let (c, den) = least_norm_through_three(&t, &[wy[0].clone(), wy[1].clone(), wy[2].add(&wy[3])], &[w2[0].clone(), w2[1].clone(), w2[2].add(&w2[3])], &d2);
        let f = numpy_polyfit(&x, &y, 1, n, &Options { w: Some(&w), rcond, ..Options::default() }, GO).unwrap(); assert_eq!(f.rank, 3, "{name}"); if !f.precise { flagged += 1; }
        for j in 0..=n { let (v, e) = (f.coef[n - j], f.coef_error[n - j]); let off = d(v).mul(&den).sub(&c[j]).over(&den).abs(); worst = worst.max(off / e); if !(off <= e) { bad.push(format!("{name}, power {j}: {v:?} for {:?}, off by {off:e}, estimate {e:e}, precise {}", c[j].over(&den), f.precise)); } }
    };
    see("close pairs".into(), [2.0, 2.0 + 1e-13, 3.0, 3.0], [5.0, 5.0, 4.0, 6.0], [1.0, 2.0, 3.0, 1.0], 3, None);
    for k in 6..=14 { let h = 10f64.powi(-k); let rcond = if k == 14 { Some(1e-17) } else { None }; // (at 1e-14 the third singular value is 0.16 of the default cut: rank 2)
        see(format!("spacing 1e-{k}"), [2.0, 2.0 + h, 3.0, 3.0], [5.0, 5.0, 4.0, 6.0], [1.0, 2.0, 3.0, 1.0], 3, rcond);
        for i in 0..20 { let mut u = || 0.5 + 1.5 * r.unit(); let (a, b, c) = (h * u(), h * u(), h * u()); let w = [u(), u(), u(), u()]; see(format!("family {i} at 1e-{k}"), [1.0 + a, 1.0 + a + b, -1.0 + c, -1.0 + c], [0.0, 0.0, 0.0, 1.0], w, 3 + i % 2, rcond); } }
    println!("largest error / estimate {worst:.3}, not precise {flagged}, above the estimate {}", bad.len()); assert!(bad.is_empty(), "{} errors above the estimate, the first {:#?}", bad.len(), &bad[..bad.len().min(3)]); assert_eq!(flagged, 0);
}
/// The same nodes with a list of three degrees, which isn't cut. (With the term for the q_k only in the estimate of cut fits: up to 2e7 times above it.)
#[test]
fn lists_of_degrees_with_close_nodes() {
    let mut r = Rng(17); let (mut bad, mut worst, mut n, one) = (Vec::new(), 0.0f64, 0, [-1.0, 1.0]);
    for k in 6..=14 { let h = 10f64.powi(-k); for i in 0..36 { let mut u = || 0.5 + 1.5 * r.unit(); let (a, b, c) = (h * u(), h * u(), h * u()); let x = [1.0 + a, 1.0 + a + b, -1.0 + c, -1.0 + c]; let w = [u(), u(), u(), u()]; let y = [[0.0, 0.0, 0.0, 1.0], [5.0, 5.0, 4.0, 6.0]][i % 2]; let degs = [[0, 1, 3], [0, 2, 3], [1, 2, 4]][i % 3];
        let f = numpy_series_fit(Basis::Power, &x, &y, 1, &degs, Some(one), Some(one), &Options { w: Some(&w), rcond: Some(1e-25), ..Options::default() }, GO).unwrap().fit; if f.rank < 3 { continue; } n += 1; assert!(f.precise); let e = ck::solve(&ck::Problem { family: ck::Family::Power, x: &pairs(&x), y: &pairs(&y), w: &w, degrees: &degs }).unwrap();
        for (j, &g) in degs.iter().enumerate() { let v = e.coefficient(j).0; let (off, est) = ((f.coef[g] - v).abs(), f.coef_error[g] + E * v.abs()); worst = worst.max(off / est); if off > est { bad.push(format!("{degs:?} at 1e-{k}, degree {g}: {:?} for {v:?}, estimate {:e}", f.coef[g], f.coef_error[g])); } } } }
    println!("{n} fits, largest error / estimate {worst:.3}, above {}", bad.len()); assert!(bad.is_empty() && n > 300, "{n} fits, {} errors above the estimate, the first {:#?}", bad.len(), &bad[..bad.len().min(3)]);
}
/// SPEC.md: where the rank isn't known to be full, an rcond below 2^-90 acts as 2^-90 (8.1e-28). Seen only with singular values that small, so with an rcond given by the user.
#[test]
fn floor_of_rcond() {
    let rank = |h: f64, n: usize, rcond: f64| { let f = numpy_polyfit(&[0.0, h, 1.0], &[1.0, 2.0, 4.0], 1, n, &Options { rcond: Some(rcond), ..Options::default() }, GO).unwrap(); assert!(f.precise); let q = f.singular_values[2.min(f.singular_values.len() - 1)] / f.singular_values[0]; (f.rank, q) };
    // 3 nodes for 4 coefficients. A third singular value between 2^-90 and 2^-60 is kept, and one below 2^-90 is cut, though it is above rcond
    for h in [1e-20, 1e-22, 1e-24, 1e-26] { let (r, q) = rank(h, 3, 1e-40); assert!(q > 2f64.powi(-90) && q < 2f64.powi(-60), "{h:e}: {q:e}"); assert_eq!(r, 3, "{h:e}"); }
    for h in [1e-29, 1e-33] { let (r, q) = rank(h, 3, 1e-40); assert!(q < 2f64.powi(-90) && q > 1e-40, "{h:e}: {q:e}"); assert_eq!(r, 2, "{h:e}"); }
    // no floor for a full set of degrees on enough nodes
    for h in [1e-22, 1e-29, 1e-33] { assert_eq!(rank(h, 2, 1e-40).0, 3, "{h:e}"); }
}
