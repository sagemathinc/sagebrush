//! Fixed numbers for every public function and every output field. tests/fixed_cases.txt: an independent calculation in 60 digits (tools/gen_fixed.py, mpmath), for four
//! small matrices, real and complex, tall and wide, at several ranks. The other numbers are exact by hand, or it is said where they come from. (R's functions have
//! R 4.3.3's recorded output, MATLAB's its published output: tests/front_ends.rs.)
mod common;
use common::never;
use cod_lstsq::front::*;
use cod_lstsq::*;
use std::collections::HashMap;

/// 2^-52
const E: f64 = f64::EPSILON;

struct Cases(HashMap<&'static str, (usize, usize, Vec<f64>)>);
impl Cases {
    fn new() -> Cases {
        let line = |l: &'static str| {
            let mut w = l.split(' ');
            let name = w.next().unwrap();
            let mut size = || w.next().unwrap().parse::<usize>().unwrap();
            let (r, c) = (size(), size());
            let v: Vec<f64> = w.map(|x| x.parse().unwrap()).collect();
            assert_eq!(v.len(), 2 * r * c, "{name}");
            (name, (r, c, v))
        };
        Cases(include_str!("fixed_cases.txt").lines().map(line).collect())
    }
    fn mat<T: Scalar>(&self, name: &str) -> Mat<T> {
        let (r, c, v) = self.0.get(name).unwrap_or_else(|| panic!("no {name}"));
        Mat::new(*r, *c, v.chunks(2).map(|z| T::from_parts(z[0], z[1])).collect()).unwrap()
    }
    fn list(&self, name: &str) -> Vec<f64> {
        self.mat::<f64>(name).into_data()
    }
}
/// The same shape and every part of every entry within 2e-14 (the entries are at most 13 in size, the condition numbers at most 4)
fn same<T: Scalar>(got: &Mat<T>, want: &Mat<T>, what: &str) {
    assert_eq!((got.rows(), got.cols()), (want.rows(), want.cols()), "{what}");
    for (x, y) in got.data().iter().zip(want.data()) {
        assert!((x.re() - y.re()).abs() < 2e-14 && (x.im() - y.im()).abs() < 2e-14, "{what}: {got:?}, right {want:?}");
    }
}
fn near(got: &[f64], want: &[f64], what: &str) {
    assert!(got.len() == want.len() && got.iter().zip(want).all(|(x, y)| (x - y).abs() < 4e-14 * y.abs().max(1.0)), "{what}: {got:?}, right {want:?}");
}
/// columns from..to
fn part<T: Scalar>(a: &Mat<T>, from: usize, to: usize) -> Mat<T> {
    Mat::new(a.rows(), to - from, a.data()[from * a.rows()..to * a.rows()].to_vec()).unwrap()
}
/// the first k rows
fn top<T: Scalar>(a: &Mat<T>, k: usize) -> Mat<T> {
    common::mat(k, a.cols(), |i, j| a.get(i, j).unwrap())
}
fn diag(m: usize, d: &[f64]) -> Mat<f64> {
    common::real(m, d.len(), |i, j| if i == j { d[i] } else { 0.0 })
}
fn ones(m: usize) -> Mat<f64> {
    common::real(m, 1, |_, _| 1.0)
}

fn decompositions<T: Scalar>(c: &Cases, name: &str, ranks: &[usize]) {
    let get = |s: &str| c.mat::<T>(&format!("{name}.{s}"));
    let (a, b, rhs) = (get("a"), get("b"), get("c"));
    let (m, n) = (a.rows(), a.cols());
    let k = m.min(n);
    let f = qr_pivoted(&a, &never).unwrap();
    let p: Vec<usize> = c.list(&format!("{name}.p")).iter().map(|x| *x as usize).collect();
    let (q, r) = (get("q"), get("r"));
    assert_eq!((f.rows(), f.cols(), f.perm()), (m, n, &p[..]));
    for l in 0..=m {
        same(&f.q(l, &never).unwrap(), &part(&q, 0, l), name);
        same(&f.r(l).unwrap(), &top(&r, l), name);
    }
    assert!(f.q(m + 1, &never).is_err() && f.r(m + 1).is_err());
    same(&f.apply(false, &b, &never).unwrap(), &get("qc"), name);
    same(&f.apply(true, &b, &never).unwrap(), &get("qhc"), name);
    // the front ends that return Q, R and P
    for g in [scipy_qr(&a, false, &never).unwrap(), matlab_qr(&a, false, &never).unwrap()] {
        same(&g.q, &q, name);
        same(&g.r, &r, name);
        assert_eq!(g.p, p);
    }
    for g in [scipy_qr(&a, true, &never).unwrap(), matlab_qr(&a, true, &never).unwrap()] {
        same(&g.q, &part(&q, 0, k), name);
        same(&g.r, &top(&r, k), name);
        assert_eq!(g.p, p);
    }
    let d: Vec<f64> = (0..k).map(|i| r.get(i, i).unwrap().re().abs()).collect();
    let est = |l: usize| c.list(&format!("{name}.{l}.estimate"));
    for &z in ranks {
        let what = format!("{name}, rank {z}");
        let g = |s: &str| c.mat::<T>(&format!("{name}.{z}.{s}"));
        let l = |s: &str| c.list(&format!("{name}.{z}.{s}"));
        // tolerances that give this rank under each rule: between what the last column kept needs and what the next one has
        let between = |x: f64, y: f64| (x * y).sqrt();
        let e = est(z);
        let ratio = e[1] / e[0];
        let cond = if z < k { ranks.iter().find(|x| **x == z + 1).map_or(ratio * 0.999, |x| between(ratio, est(*x)[1] / est(*x)[0])) } else { 0.0 };
        let abs = if z < k { between(d[z - 1], d[z]) } else { d[z - 1] / 2.0 };
        for (rule, ends) in [
            (RankRule::Condition(cond), &e[..]),
            (RankRule::Diagonal(abs / d[0]), &[d[0], d[z - 1]][..]),
            (RankRule::Absolute(abs), &[d[0], d[z - 1]]),
            (RankRule::Fixed(z), &[d[0], d[z - 1]]),
        ] {
            let s = cod(&a, rule, &never).unwrap();
            let rk = s.rank();
            assert_eq!((rk.rank, s.rule()), (z, rule), "{what}");
            near(&[rk.smax, rk.smin], ends, &format!("{what}, {rule:?}"));
            assert_eq!(f.rank(rule).unwrap(), rk);
            near(&[s.dropped(), f.dropped(z)], &[l("dropped"), l("dropped")].concat(), &what);
            assert_eq!(s.qr().perm(), &p[..]);
            same(&s.t().unwrap(), &g("t"), &what);
            same(&s.z(&never).unwrap(), &g("z"), &what);
            let v = g("vectors");
            same(&s.row_space(&never).unwrap(), &part(&v, 0, z), &what);
            same(&s.null_space(&never).unwrap(), &part(&v, z, n), &what);
            same(&s.range(&never).unwrap(), &part(&q, 0, z), &what);
            same(&s.left_null_space(&never).unwrap(), &part(&q, z, m), &what);
            same(&s.pinv(&never).unwrap(), &g("pinv"), &what);
            let (x, r2) = lstsq_min_norm(&a, &b, rule, &never).unwrap();
            assert_eq!(r2, rk);
            for x in [x, s.solve(&b, &never).unwrap()] {
                same(&x.x, &g("x"), &what);
                near(&x.residual_norms, &l("norms"), &what);
            }
            let x = s.solve_adjoint(&rhs, &never).unwrap();
            same(&x.x, &g("adjoint"), &what);
            near(&x.residual_norms, &l("adjoint_norms"), &what);
        }
        let x = f.solve_basic(z, &b, &never).unwrap();
        same(&x.x, &g("basic"), &what);
        near(&x.residual_norms, &l("norms"), &what);
        // SciPy's gelsy: its cond is the rule Condition. MATLAB: an absolute tolerance
        let x = scipy_lstsq_gelsy(&a, &b, Some(cond), &never).unwrap();
        same(&x.x, &g("x"), &what);
        assert!(x.rank == z && x.residuals.is_empty() && x.s.is_none());
        let warning = (z < k).then_some(RankDeficient { rank: z, tol: abs });
        let (x, w) = matlab_lsqminnorm(&a, &b, Some(abs), &never).unwrap();
        same(&x, &g("x"), &what);
        assert_eq!(w, warning);
        let (qr, cd) = (matlab_decomposition(&a, MatlabKind::Qr, Some(abs), &never).unwrap(), matlab_decomposition(&a, MatlabKind::Cod, Some(abs), &never).unwrap());
        assert_eq!((qr.rank(), cd.rank(), qr.warning(), cd.warning()), (z, z, warning, warning));
        same(&qr.solve(&b, &never).unwrap(), &g("basic"), &what);
        same(&cd.solve(&b, &never).unwrap(), &g("x"), &what);
        assert!(qr.solve_adjoint(&rhs, &never).is_none());
        same(&cd.solve_adjoint(&rhs, &never).unwrap().unwrap(), &g("adjoint"), &what);
        if z == k {
            // the defaults, at full rank
            let (x, w) = matlab_mldivide(&a, &b, &never).unwrap();
            same(&x, &g("basic"), &what);
            assert!(w.is_none());
            same(&scipy_lstsq_gelsy(&a, &b, None, &never).unwrap().x, &g("x"), &what);
            let (x, r) = pinv_cod(&a, &never).unwrap();
            same(&x, &g("pinv"), &what);
            assert_eq!(r, k);
        }
    }
}
#[test]
fn every_output_against_60_digits() {
    let c = Cases::new();
    decompositions::<f64>(&c, "tall", &[2, 3, 4]);
    decompositions::<f64>(&c, "wide", &[2, 4]);
    // (a real matrix as a complex one: the other code)
    decompositions::<C64>(&c, "tall", &[2, 3, 4]);
    decompositions::<C64>(&c, "complex", &[1, 2, 3]);
    decompositions::<C64>(&c, "complexwide", &[2, 3]);
}

/// The estimates and `dropped` are in A's units, also where the columns or the estimates are held with exponents of their own: the same numbers times 2^e.
#[test]
fn estimates_at_other_scales() {
    let c = Cases::new();
    let a: Mat<f64> = c.mat("tall.a");
    let (all, two_) = (c.list("tall.4.estimate"), c.list("tall.2.estimate"));
    for e in [-1000, -750, -320, 0, 320, 990, 1005, 1019] {
        let f = qr_pivoted(&common::map(&a, |x| common::two(x, e)), &never).unwrap();
        for (rule, want) in [(RankRule::default_for(5, 4), &all), (RankRule::Condition(0.6), &two_)] {
            let r = f.rank(rule).unwrap();
            assert_eq!(r.rank, if want == &all { 4 } else { 2 });
            near(&[common::two(r.smax, -e), common::two(r.smin, -e)], want, &format!("2^{e}"));
        }
        near(&[common::two(f.dropped(2), -e)], &c.list("tall.2.dropped"), "dropped");
    }
}

/// b is already small, 2^-690, and R x = 2^1310 on the way to x = (-2^310, 2^310) is over the range: b has to go lower still, to 2^-990. By hand, exact.
#[test]
fn a_small_right_hand_side_goes_lower() {
    let p = |e: i32| common::two(1.0, e);
    let a = Mat::from_row_major(2, 2, &[p(1000), p(1000), 0.0, p(-1000)]).unwrap();
    let b = Mat::new(2, 1, vec![0.0, p(-690)]).unwrap();
    let c = cod(&a, RankRule::Fixed(2), &never).unwrap();
    for x in [c.solve(&b, &never).unwrap(), c.qr().solve_basic(2, &b, &never).unwrap()] {
        assert_eq!((x.x.data(), &x.residual_norms[..]), (&[-p(310), p(310)][..], &[0.0][..]));
    }
}

fn from_svd<T: Scalar>(c: &Cases, name: &str, ranks: &[usize]) {
    let get = |s: &str| c.mat::<T>(&format!("{name}.{s}"));
    let (a, b, u, v, s) = (get("a"), get("b"), get("u"), get("v"), c.list(&format!("{name}.s")));
    let (m, n) = (a.rows(), a.cols());
    let d = SvdInput { u: &u, s: &s, v: &v };
    for &z in ranks {
        let what = format!("{name}, {z} singular values");
        let (x, norms) = (get(&format!("svd{z}.x")), c.list(&format!("{name}.svd{z}.norms")));
        let full = z == s.len();
        let cut = if full { s[z - 1] / 2.0 } else { (s[z - 1] * s[z]).sqrt() } / s[0];
        for rule in [SvdRule::Gelsd(cut), SvdRule::Gelss(cut)] {
            let r = lstsq_from_svd(&d, &b, rule, &never).unwrap();
            same(&r.x, &x, &what);
            assert_eq!(r.rank, z);
            near(&r.residual_norms, &norms, &what);
        }
        let squared: Vec<f64> = norms.iter().map(|x| x * x).collect();
        let mut all = vec![(numpy_lstsq(&d, &b, Some(cut), &never).unwrap(), false)];
        for w in [SvdDriver::Gelsd, SvdDriver::Gelss] {
            all.push((scipy_lstsq_svd(&d, &b, Some(cut), w, &never).unwrap(), true));
            if full {
                all.push((scipy_lstsq_svd(&d, &b, None, w, &never).unwrap(), true));
            }
        }
        if full {
            all.push((numpy_lstsq(&d, &b, None, &never).unwrap(), false));
        }
        for (r, scipy) in all {
            same(&r.x, &x, &what);
            assert_eq!((r.rank, r.s.as_ref()), (z, Some(&s)), "{what}");
            if m > n && z == n {
                near(&r.residuals, &squared, &what);
            } else if m > n && scipy {
                assert!(r.residuals.len() == b.cols() && r.residuals.iter().all(|x| x.is_nan()), "{what}");
            } else {
                assert!(r.residuals.is_empty(), "{what}");
            }
        }
    }
}
#[test]
fn svd_paths_against_60_digits() {
    let c = Cases::new();
    from_svd::<f64>(&c, "tall", &[2, 4]);
    from_svd::<f64>(&c, "wide", &[4]);
    from_svd::<C64>(&c, "complex", &[2, 3]);
}
#[test]
fn a_deficient_matrix_at_the_defaults() {
    // 4 x 3 integers of rank 2: the pseudoinverse and x in 60 digits, and the tolerance 4 2^-52 max ||a_j||
    let c = Cases::new();
    let (a, b): (Mat<f64>, Mat<f64>) = (c.mat("deficient.a"), c.mat("deficient.b"));
    let (p, r) = pinv_cod(&a, &never).unwrap();
    same(&p, &c.mat("deficient.pinv"), "pinv_cod");
    assert_eq!(r, 2);
    let (x, w) = matlab_lsqminnorm(&a, &b, None, &never).unwrap();
    same(&x, &c.mat("deficient.x"), "lsqminnorm");
    let (w, v) = (w.unwrap(), matlab_mldivide(&a, &b, &never).unwrap().1.unwrap());
    let tol = c.list("deficient.tol")[0];
    assert!(w.rank == 2 && w == v && (w.tol / tol - 1.0).abs() < 1e-14, "{w:?}, {tol:e}");
    assert_eq!(w.to_string(), "Rank deficient, rank = 2, tol =  8.426000e-15.");
    // (the same tolerance where |R_11| is held with an exponent of its own)
    let up = common::map(&a, |x| common::two(x, 1015));
    let w = matlab_mldivide(&up, &b, &never).unwrap().1.unwrap();
    assert!(w.rank == 2 && (w.tol / common::two(tol, 1015) - 1.0).abs() < 1e-14);
}
/// The default tolerances and what stands in for a senseless one, as numbers: documented (SPEC.md, the tables of front ends), and exact on diagonal matrices.
#[test]
fn default_tolerances() {
    assert_eq!(RankRule::default_for(5, 3), RankRule::Condition(5.0 * E));
    assert_eq!(RankRule::default_for(3, 5), RankRule::Condition(5.0 * E));
    assert_eq!(RankRule::default_for(1 << 52, 1), RankRule::Condition(0.5));
    for (rule, cut) in [
        (SvdRule::Gelsd(0.3), 0.3), (SvdRule::Gelsd(0.0), E / 2.0), (SvdRule::Gelsd(-1.0), E / 2.0), (SvdRule::Gelsd(1.0), E / 2.0), (SvdRule::Gelsd(7.0), E / 2.0),
        (SvdRule::Gelss(0.3), 0.3), (SvdRule::Gelss(0.0), 0.0), (SvdRule::Gelss(-1.0), E / 2.0), (SvdRule::Gelss(1.0), 1.0), (SvdRule::Gelss(7.0), 7.0),
    ] {
        assert_eq!(rule.cut(), Ok(cut), "{rule:?}");
    }
    assert_eq!((SvdRule::Gelsd(f64::NAN).cut(), SvdRule::Gelss(f64::NAN).cut()), (Err(LsError::Tolerance), Err(LsError::Tolerance)));
    // diag(1, 1, x) in 5 rows: the rank changes at x = the relative tolerance
    let (u, v) = (diag(5, &[1.0; 3]), diag(3, &[1.0; 3]));
    let ranks = |x: f64| {
        let (a, s, b) = (diag(5, &[1.0, 1.0, x]), [1.0, 1.0, x], ones(5));
        let d = SvdInput { u: &u, s: &s, v: &v };
        let own = lstsq_min_norm(&a, &b, RankRule::default_for(5, 3), &never).unwrap().1.rank;
        let matlab = matlab_decomposition(&a, MatlabKind::Cod, None, &never).unwrap().rank();
        let numpy = numpy_lstsq(&d, &b, None, &never).unwrap().rank;
        let scipy = [SvdDriver::Gelsd, SvdDriver::Gelss].map(|w| scipy_lstsq_svd(&d, &b, None, w, &never).unwrap().rank);
        ([own, matlab, numpy, pinv_cod(&a, &never).unwrap().1], [scipy[0], scipy[1], scipy_lstsq_gelsy(&a, &b, None, &never).unwrap().rank])
    };
    assert_eq!(ranks(5.01 * E), ([3; 4], [3; 3]));
    assert_eq!(ranks(4.99 * E), ([2; 4], [3; 3]));
    assert_eq!(ranks(1.01 * E), ([2; 4], [3; 3]));
    assert_eq!(ranks(0.99 * E), ([2; 4], [2; 3]));
    // rcond = -1 is 2^-53 in NumPy
    for (x, r) in [(0.51 * E, 3), (0.49 * E, 2)] {
        let s = [1.0, 1.0, x];
        assert_eq!(numpy_lstsq(&SvdInput { u: &u, s: &s, v: &v }, &ones(5), Some(-1.0), &never).unwrap().rank, r);
    }
}
#[test]
fn ties() {
    // norms 1 and 1 + d: MATLAB's front ends take the first column up to d = 1e-12, the others the longer one always
    for (d, matlab) in [(0.9e-12, 0), (1.1e-12, 1)] {
        let a = diag(2, &[1.0, 1.0 + d]);
        let kind = |k| matlab_decomposition(&a, k, None, &never).unwrap();
        let (MatlabDecomposition::Qr { qr, .. }, MatlabDecomposition::Cod { cod, .. }) = (kind(MatlabKind::Qr), kind(MatlabKind::Cod)) else { panic!("the other kind") };
        assert_eq!([matlab_qr(&a, true, &never).unwrap().p[0], qr.perm()[0], cod.qr().perm()[0]], [matlab; 3], "{d:e}");
        assert_eq!([qr_pivoted(&a, &never).unwrap().perm()[0], scipy_qr(&a, true, &never).unwrap().p[0]], [1; 2]);
    }
}
/// R's functions once more by numbers in 60 digits: with every column kept, x and the residual are those of the other paths; and a tolerance that sends a column away.
#[test]
fn r_by_60_digits() {
    let c = Cases::new();
    let (a, b): (Mat<f64>, Mat<f64>) = (c.mat("tall.a"), c.mat("tall.b"));
    let (x, norms) = (c.mat("tall.4.x"), c.list("tall.4.norms"));
    let l = r_lm_fit(&a, &b, 1e-7, false, &never).unwrap();
    same(&l.coefficients.coef, &x, "coefficients");
    assert_eq!((l.rank, l.df_residual, &l.coefficients.aliased[..], l.qr.rank(), l.qr.pivot()), (4, 1, &[false; 4][..], 4, &[0, 1, 2, 3][..]));
    let f = r_qr(&a, 1e-7, &never).unwrap();
    same(&f.coef(&b, &never).unwrap().coef, &x, "qr.coef");
    same(&f.solve(&b, &never).unwrap(), &x, "qr.solve");
    same(&f.resid(&b, &never).unwrap(), &l.residuals, "qr.resid");
    same(&f.fitted(&b, &never).unwrap(), &l.fitted, "qr.fitted");
    for (j, norm) in norms.iter().enumerate() {
        let col = |m: &Mat<f64>| part(m, j, j + 1).into_data();
        let ax: Vec<f64> = (0..5).map(|i| (0..4).map(|k| a.get(i, k).unwrap() * x.get(k, j).unwrap()).sum()).collect();
        near(&col(&l.fitted), &ax, "fitted");
        let e: Vec<f64> = col(&b).iter().zip(&ax).map(|(b, y)| b - y).collect();
        near(&col(&l.residuals), &e, "residuals");
        // the effects are Q' y: the last one is the residual's length
        near(&[col(&l.effects)[4].abs()], &[*norm], "effects");
    }
    // (3, 4) after e1: 4/5 of it remains, by hand
    let y = Mat::from_row_major(2, 2, &[1.0, 3.0, 0.0, 4.0]).unwrap();
    assert_eq!([0.79, 0.81].map(|t| r_qr(&y, t, &never).unwrap().rank()), [2, 1]);
}
#[test]
fn values_and_their_arithmetic() {
    let m = Mat::new(2, 3, vec![1.0, 2.0, 3.0, 4.0, 5.0, 6.0]).unwrap();
    assert_eq!((m.rows(), m.cols(), m.data()), (2, 3, &[1.0, 2.0, 3.0, 4.0, 5.0, 6.0][..]));
    assert_eq!((m.get(1, 0), m.get(0, 2), m.get(2, 0), m.get(0, 3)), (Some(2.0), Some(5.0), None, None));
    assert_eq!(Mat::from_row_major(2, 3, &[1.0, 3.0, 5.0, 2.0, 4.0, 6.0]), Ok(m.clone()));
    assert_eq!(m.into_data(), [1.0, 2.0, 3.0, 4.0, 5.0, 6.0]);
    assert_eq!((Mat::new(2, 2, vec![1.0; 3]), Mat::from_row_major(2, 2, &[1.0; 5])), (Err(LsError::Shape), Err(LsError::Shape)));
    assert_eq!(Mat::<f64>::new(usize::MAX, 2, vec![]), Err(LsError::Shape));
    let (x, y) = (C64::new(1.0, 2.0), C64::new(3.0, -5.0));
    assert_eq!((x + y, x - y, x * y, -x), (C64::new(4.0, -3.0), C64::new(-2.0, 7.0), C64::new(13.0, 1.0), C64::new(-1.0, -2.0)));
    assert_eq!((x.conj(), x.scale(3.0), C64::new(3.0, 4.0).recip()), (C64::new(1.0, -2.0), C64::new(3.0, 6.0), C64::new(0.12, -0.16)));
    assert_eq!((x.re(), x.im(), C64::from_re(2.0), C64::from_parts(2.0, 3.0), C64::ONE), (1.0, 2.0, C64::new(2.0, 0.0), C64::new(2.0, 3.0), C64::new(1.0, 0.0)));
    assert_eq!((f64::from_parts(2.0, 3.0), f64::from_re(2.0), 2.0.im(), 2.0.re(), 2.0.conj(), 2.0.scale(3.0), 4.0.recip()), (2.0, 2.0, 0.0, 2.0, 2.0, 6.0, 0.25));
    assert_eq!((<f64 as Scalar>::ONE, [<f64 as Scalar>::COMPLEX, <C64 as Scalar>::COMPLEX]), (1.0, [false, true]));
    use LsError::*;
    let text = [Shape, TooLarge, NotFinite, Cancelled, Tolerance, Singular, Overflow, Empty, BadSvd].map(|e| e.to_string());
    assert_eq!(text, [
        "the shapes don't fit", "the matrix is too large", "a NaN or an infinity in the data", "cancelled", "the tolerance is NaN or out of its range", "singular matrix",
        "the solution is out of range", "0 cases", "not a singular value decomposition",
    ]);
}
/// What no address space holds is refused before anything is allocated; there is no other limit.
#[test]
fn limits() {
    let empty = |m: usize, n: usize| Mat::<f64>::new(m, n, vec![]).unwrap();
    let tall = cod(&empty(1 << 40, 0), RankRule::Fixed(0), &never).unwrap();
    assert_eq!(tall.qr().q(1 << 40, &never), Err(LsError::TooLarge));
    assert_eq!(tall.left_null_space(&never), Err(LsError::TooLarge));
    assert_eq!(qr_pivoted(&empty(0, 1 << 60), &never).unwrap_err(), LsError::TooLarge);
    assert_eq!(r_qr(&empty(0, 1 << 60), 0.1, &never).unwrap_err(), LsError::TooLarge);
    // right-hand sides without entries, on every path; as many as memory holds are taken
    let (none, many) = (empty(0, 0), empty(0, 1 << 60));
    assert_eq!(scipy_lstsq_gelsy(&none, &empty(0, (1 << 24) + 1), None, &never).unwrap().x.cols(), (1 << 24) + 1);
    let c = cod(&none, RankRule::Fixed(0), &never).unwrap();
    let d = SvdInput { u: &none, s: &[], v: &none };
    for r in [
        c.solve(&many, &never).map(|_| ()), c.solve_adjoint(&many, &never).map(|_| ()), c.qr().solve_basic(0, &many, &never).map(|_| ()), lstsq_from_svd(&d, &many, SvdRule::Gelss(0.0), &never).map(|_| ()),
        numpy_lstsq(&d, &many, None, &never).map(|_| ()), scipy_lstsq_svd(&d, &many, None, SvdDriver::Gelsd, &never).map(|_| ()), scipy_lstsq_gelsy(&none, &many, None, &never).map(|_| ()),
        matlab_mldivide(&none, &many, &never).map(|_| ()), matlab_lsqminnorm(&none, &many, None, &never).map(|_| ()), r_qr(&none, 0.1, &never).unwrap().coef(&many, &never).map(|_| ()),
    ] {
        assert_eq!(r, Err(LsError::TooLarge));
    }
}
/// Every function that takes `cancel` stops for it.
#[test]
fn every_function_can_be_cancelled() {
    let c = Cases::new();
    let (a, b, rhs): (Mat<f64>, Mat<f64>, Mat<f64>) = (c.mat("tall.a"), c.mat("tall.b"), c.mat("tall.c"));
    let (u, v, s) = (c.mat("tall.u"), c.mat("tall.v"), c.list("tall.s"));
    let d = SvdInput { u: &u, s: &s, v: &v };
    let stop = &|| true;
    let f = cod(&a, RankRule::Fixed(2), &never).unwrap();
    let q = f.qr();
    let r = r_qr(&a, 1e-7, &never).unwrap();
    let ml = [MatlabKind::Qr, MatlabKind::Cod].map(|k| matlab_decomposition(&a, k, None, &never).unwrap());
    fn no<T>(r: Result<T, LsError>) -> Option<LsError> {
        r.err()
    }
    let all = [
        no(qr_pivoted(&a, stop)), no(q.q(2, stop)), no(q.apply(true, &b, stop)), no(q.apply(false, &b, stop)), no(q.solve_basic(2, &b, stop)),
        no(cod(&a, RankRule::Fixed(2), stop)), no(f.z(stop)), no(f.range(stop)), no(f.left_null_space(stop)), no(f.null_space(stop)), no(f.row_space(stop)),
        no(f.solve(&b, stop)), no(f.solve_adjoint(&rhs, stop)), no(f.pinv(stop)), no(lstsq_min_norm(&a, &b, RankRule::Fixed(2), stop)),
        no(lstsq_from_svd(&d, &b, SvdRule::Gelsd(0.1), stop)), no(numpy_lstsq(&d, &b, None, stop)), no(scipy_lstsq_svd(&d, &b, None, SvdDriver::Gelss, stop)),
        no(scipy_lstsq_gelsy(&a, &b, None, stop)), no(scipy_qr(&a, true, stop)), no(matlab_qr(&a, true, stop)), no(matlab_mldivide(&a, &b, stop)),
        no(matlab_lsqminnorm(&a, &b, None, stop)), no(matlab_decomposition(&a, MatlabKind::Qr, None, stop)), no(ml[0].solve(&b, stop)), no(ml[1].solve(&b, stop)),
        no(ml[1].solve_adjoint(&rhs, stop).unwrap()), no(pinv_cod(&a, stop)),
        no(r_qr(&a, 1e-7, stop)), no(r.coef(&b, stop)), no(r.solve(&b, stop)), no(r.resid(&b, stop)), no(r.fitted(&b, stop)), no(r_lm_fit(&a, &b, 1e-7, true, stop)),
    ];
    for (i, e) in all.iter().enumerate() {
        assert_eq!(*e, Some(LsError::Cancelled), "number {i}");
    }
}
