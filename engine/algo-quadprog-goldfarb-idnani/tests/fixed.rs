//! Fixed numbers for every public function and every output field. Unless a comment says otherwise they come from check/fixed.py, which computes each
//! field in fractions from its definition in SPEC.md (20 digits; no code of src/).
use goldfarb_idnani::*;

const NONE: Options = Options { max_changes: None, cancel: None };

#[track_caller]
fn near(got: f64, want: f64, tol: f64) {
    assert!((got - want).abs() <= tol * want.abs(), "{got:e} {want:e}");
}

#[track_caller]
fn all(got: &[f64], want: &[f64], tol: f64) {
    assert_eq!(got.len(), want.len());
    got.iter().zip(want).for_each(|(g, w)| near(*g, *w, tol));
}

// G = L L', L = (2 0 0; 1 2 0; 0 1 2); one equation, whose multiplier is negative, and three inequalities, one of which enters and leaves
const G: [f64; 9] = [4., 2., 0., 2., 5., 2., 0., 2., 5.];
const L: [f64; 9] = [2., 1., 0., 9., 2., 1., 9., 9., 2.]; // what is above the diagonal isn't read
const A: [f64; 3] = [-7., -5., -4.];
const C: [f64; 12] = [-3., -1., 1., -2., 1., 0., 3., 2., 2., 3., 2., 3.];
const B: [f64; 4] = [-2., -3., -1., -2.];
const FREE: [f64; 3] = [-1.765625, 0.03125, -0.8125];

/// The problem in all four forms of input, and the solver called in both ways; every form must pass.
fn mixed(max_changes: Option<usize>, test: impl Fn(&Solution)) {
    let sparse = Columns::Csc { colptr: &[0, 3, 5, 8, 11], rowind: &[0, 1, 2, 1, 0, 2, 0, 1, 0, 1, 2], values: &[-3., -1., 1., 1., -2., 2., 3., 2., 3., 2., 3.] };
    let o = Options { max_changes, ..NONE };
    for g in [Hessian::Matrix(&G), Hessian::Factor(&L)] {
        let f = Factored::new(3, g, None).unwrap();
        for c in [Columns::Dense(&C), sparse] {
            let p = Problem { a: &A, c, b: &B, me: 1 };
            test(&solve(3, g, &p, &o).unwrap());
            test(&f.solve(&p, &o).unwrap());
        }
    }
}

#[test]
fn example_by_hand() {
    let c = [1., 1., 1., 0., 1., 2., 2., -1., 1.];
    let p = Problem { a: &[1., 2., -1.], c: Columns::Dense(&c), b: &[-4., 1., 3.], me: 0 };
    let s = solve(3, Hessian::Matrix(&[1., 0., 0., 0., 1., 0., 0., 0., 1.]), &p, &NONE).unwrap();
    // by hand: the last two constraints hold with equality, 6v + u = 4 and v + 5u = 1
    near(s.objective, -48. / 29., 3e-16);
    all(&s.unconstrained, &[1., 2., -1.], 0.);
    all(&s.u, &[0., 2. / 29., 19. / 29.], 3e-16);
    // these x are the exact ones rounded, and their errors in fractions
    assert_eq!((&s.x[..], &s.active[..]), (&[67. / 29., 41. / 29., -6. / 29.][..], &[2, 1][..]));
    near(s.stationarity, 2.0122792320824601844e-17, 1e-12);
    near(s.violation, 1.9631992508615573436e-17, 1e-12);
    near(s.sensitivity, 4.3604479464280004189e-15, 1e-9);
}

#[test]
fn every_field_at_the_solution() {
    mixed(None, |s| {
        assert_eq!((s.status, &s.active[..], s.added, s.dropped), (Status::Optimal, &[0, 2][..], 3, 1));
        all(&s.x, &[0.37404580152671755725, -0.091603053435114503817, -0.96946564885496183206], 3e-16);
        all(&s.u, &[-2.1908396946564885496, 0., 0.58015267175572519084, 0.], 3e-16);
        all(&s.unconstrained, &FREE, 0.);
        near(s.objective, 1.0419847328244274809, 3e-16);
        near(s.sensitivity, 2.1749135472598176686e-15, 1e-9);
        assert!(s.dependent.is_empty() && s.certificate.is_none());
        // of the exact x and u, rounded
        near(s.violation, 3.2697665518411760122e-17, 1e-12);
        near(s.gap, 5.0108348344246140151e-17, 1e-12);
        near(s.gap_ratio, 8.3446052173908073134e-18, 1e-12);
    });
    // with L given the terms of G x are those of L (L'x): the same here, where no entry of G cancels, and larger in the second problem, L = (1 0 0; 2 1 0; 3 -3 3)
    for g in [Hessian::Matrix(&G), Hessian::Factor(&L)] {
        near(solve(3, g, &Problem { a: &A, c: Columns::Dense(&C), b: &B, me: 1 }, &NONE).unwrap().stationarity, 4.2591632371035713878e-17, 1e-12);
    }
    for (g, want) in [(Hessian::Matrix(&[1., 2., 3., 2., 5., 3., 3., 3., 27.]), 3.3358813885323085832e-17), (Hessian::Factor(&[1., 2., 3., 0., 1., -3., 0., 0., 3.]), 2.5019110414032770406e-17)] {
        let s = solve(3, g, &Problem { a: &[7., 4., 7.], c: Columns::Dense(&[]), b: &[], me: 0 }, &NONE).unwrap();
        assert_eq!(s.x, [71., -74. / 3., -44. / 9.]);
        near(s.stationarity, want, 1e-12);
    }
}

/// Stopped after k changes: here violation, gap and gap ratio are no rounding.
#[test]
fn every_field_at_the_limit() {
    let zero = |s: &Solution| assert!(s.status == Status::Limit && s.stationarity < 1e-15 && s.dependent.is_empty() && s.certificate.is_none());
    mixed(Some(0), |s| {
        zero(s);
        assert_eq!((s.active.len(), s.added, s.dropped, s.gap, s.gap_ratio, s.sensitivity), (0, 0, 0, 0., 0., 0.));
        all(&s.x, &FREE, 0.);
        all(&s.u, &[0.; 4], 0.);
        near(s.objective, -7.7265625, 0.);
        near(s.violation, 0.79270633397312859885, 1e-15);
    });
    mixed(Some(1), |s| {
        zero(s);
        assert_eq!((&s.active[..], s.added, s.dropped), (&[0][..], 1, 0));
        all(&s.x, &[0.24840764331210191083, -0.050955414012738853503, -1.3057324840764331210], 1e-15);
        all(&s.u, &[-2.6305732484076433121, 0., 0., 0.], 1e-15);
        near(s.objective, 0.76114649681528662420, 1e-15);
        near(s.violation, 0.21714285714285714286, 1e-14);
        near(s.sensitivity, 2.8574333117285101248e-15, 1e-9);
    });
    mixed(Some(2), |s| {
        zero(s);
        assert_eq!((&s.active[..], s.added, s.dropped), (&[0, 3][..], 2, 0));
        all(&s.x, &[0.38877338877338877339, -0.13305613305613305613, -0.96673596673596673597], 1e-15);
        all(&s.u, &[-2.3471933471933471933, 0., 0., 0.41580041580041580042], 1e-15);
        near(s.objective, 1.0259875259875259875, 1e-15);
        near(s.violation, 0.0076190476190476190476, 1e-13);
    });
    mixed(Some(3), |s| {
        zero(s);
        assert_eq!((&s.active[..], s.added, s.dropped), (&[0][..], 2, 1));
        all(&s.x, &[0.37110481586402266289, -0.090651558073654390935, -0.97733711048158640227], 1e-15);
        all(&s.u, &[-2.2011331444759206799, 0., 0.56657223796033994334, 0.], 1e-14);
        near(s.objective, 1.0289906828559734851, 1e-15);
        near(s.violation, 0.0053333333333333333333, 1e-12);
        near(s.gap, -0.012840164033095522795, 1e-12);
        near(s.gap_ratio, 0.00096695331292558221543, 1e-12);
        near(s.sensitivity, 1.9275197061927097224e-15, 1e-9);
    });
    // units: a and b times 8, constraint 2 divided by 4: x times 8, u_2 times 32, the others times 8, the objective times 64, the ratios as before
    let (mut c, mut b) = (C, B.map(|v| 8. * v));
    c[6..9].iter_mut().for_each(|v| *v /= 4.);
    b[2] /= 4.;
    let s = solve(3, Hessian::Matrix(&G), &Problem { a: &A.map(|v| 8. * v), c: Columns::Dense(&c), b: &b, me: 1 }, &Options { max_changes: Some(3), ..NONE }).unwrap();
    all(&s.x, &[2.9688385269121813031, -0.72521246458923512748, -7.8186968838526912182], 1e-15);
    all(&s.u, &[-17.609065155807365439, 0., 18.130311614730878187, 0.], 1e-14);
    near(s.objective, 65.855403702782303046, 1e-15);
    near(s.gap, -0.82177049811811345888, 1e-12);
    near(s.gap_ratio, 0.00096695331292558221543, 1e-12);
}

/// Without constraints the gap is r'G^-1 r / 2, r the rounding of x.
#[test]
fn the_gap_of_a_rounded_minimiser() {
    let s = solve(2, Hessian::Matrix(&[3., 1., 1., 5.]), &Problem { a: &[1., 2.], c: Columns::Dense(&[]), b: &[], me: 0 }, &NONE).unwrap();
    assert_eq!((&s.x[..], &s.unconstrained[..]), (&[3. / 14., 5. / 14.][..], &[3. / 14., 5. / 14.][..]));
    near(s.objective, -13. / 28., 2e-16);
    near(s.gap, 2.7513284919817655044e-34, 1e-10);
    near(s.gap_ratio, 2.1761920275561987040e-34, 1e-10);
    near(s.stationarity, 1.3877787806198869814e-17, 1e-12);
}

/// x_2 is about 1e-20 of x_1, and the rounding of its row is judged by the allowance for the whole: by the least datum, a_3 / 2 or 2 b, or by the size of x.
#[test]
fn the_allowance_for_the_whole() {
    let g = [4., 1e-20, 0., 1e-20, 5., 0., 0., 0., 4.];
    let (big, p) = (2f64.powi(40), 2f64.powi(-13));
    let run = |a: [f64; 3], c: &[f64], b: &[f64]| solve(3, Hessian::Matrix(&g), &Problem { a: &a, c: Columns::Dense(c), b, me: b.len() }, &NONE).unwrap();
    for (s, x, want) in [
        (run([big, 0., 1.], &[], &[]), [big / 4., -big / 4. / 5e20, 0.25], 1.7957606507507368138e-17),
        (run([big, 0., 0.], &[0., 0., 1.], &[3.]), [big / 4., -big / 4. / 5e20, 3.], 1.1993257213947588189e-17),
        (run([4., 0., 4. - 8. * p], &[1., 0., 1.], &[0.]), [p, -p / 5e20, -p], 3.6125626548885910324e-28),
    ] {
        assert_eq!(s.status, Status::Optimal);
        all(&s.x, &x, 3e-16);
        near(s.stationarity, want, 1e-9);
    }
}

/// Off the diagonal 9e-13 above and 0 below: only the symmetric part 4.5e-13 counts. By hand: x = (1, -4.5e-13) and (-4.5e-13, 1), to 1e-24.
#[test]
fn a_matrix_that_is_nearly_symmetric() {
    for (a, x) in [([1., 0.], [1., -4.5e-13]), ([0., 1.], [-4.5e-13, 1.])] {
        for g in [[1., 9e-13, 0., 1.], [1., 0., 9e-13, 1.]] {
            let s = solve(2, Hessian::Matrix(&g), &Problem { a: &a, c: Columns::Dense(&[]), b: &[], me: 0 }, &NONE).unwrap();
            assert_eq!(s.status, Status::Optimal);
            all(&s.x, &x, 1e-15);
        }
    }
}

/// G = tridiag(-1, 4, -1), a load of (10, 7) in the middle and bounds that hold both unknowns at 1; and a load of 1 at one end. By hand, t = 2 - sqrt(3): x falls by t
/// from one unknown to the next (the far end is too far to matter), u = (7 + t, 4 + t).
#[test]
fn loads_in_one_place() {
    let g = |n: usize| (0..n * n).map(|k| [4., -1., 0.][(k / n).abs_diff(k % n).min(2)]).collect::<Vec<_>>();
    let (n, k, t, t2) = (150, 75, 0.26794919243112270647, 0.071796769724490825890);
    let mut a = vec![0.; n];
    (a[k], a[k + 1]) = (10., 7.);
    let c = Columns::Csc { colptr: &[0, 1, 2], rowind: &[k, k + 1], values: &[-1., -1.] };
    let s = solve(n, Hessian::Matrix(&g(n)), &Problem { a: &a, c, b: &[-1., -1.], me: 0 }, &NONE).unwrap();
    assert_eq!(s.status, Status::Optimal);
    all(&s.x[k - 2..k + 4], &[t2, t, 1., 1., t, t2], 4e-16);
    all(&s.u, &[7. + t, 4. + t], 4e-16);
    let n = 600;
    let mut a = vec![0.; n];
    a[0] = 1.;
    let s = solve(n, Hessian::Matrix(&g(n)), &Problem { a: &a, c: Columns::Dense(&[]), b: &[], me: 0 }, &NONE).unwrap();
    assert_eq!((s.status, s.x[n - 1]), (Status::Optimal, 0.));
    all(&s.x[..2], &[t, t2], 4e-16);
}

/// x_1 + x_2 = 1, x_1 + (1 + d) x_2 >= 1 + 3d, beside an unknown of 1e5 in no constraint: the smaller d, the farther rounding moves x.
#[test]
fn nearly_dependent_normals() {
    use Status::*;
    for (d, status, want) in [
        (2f64.powi(-20), Optimal, 1.3629123845764364133e-9),
        (1.31e-9, Optimal, 9.9219330176559337781e-7),
        (1.23e-9, Tolerable, 0.0000010567262011564199697),
        (1.31e-12, Tolerable, 0.00099217149279924140042),
        (1.23e-12, Inaccurate, 0.0010567783542572623405),
    ] {
        let c = [1., 1., 0., 1., 1. + d, 0.];
        let s = solve(3, Hessian::Matrix(&[4., 0., 0., 0., 1., 0., 0., 0., 1.]), &Problem { a: &[0., 0., 1e5], c: Columns::Dense(&c), b: &[1., 1. + 3. * d], me: 1 }, &NONE).unwrap();
        assert!(s.status == status && s.gap_ratio < 1e-11 && s.violation.max(s.stationarity) < 1e-16, "{d:e} {s:?}");
        near(s.sensitivity, want, 1e-6); // without refinement 1e-16 / d
    }
}

/// (1, 2, 3)x = 1 and (1, 2 + d, 3)x = 1 + 2d, d = 1e-11: no axis is orthogonal to the normals, so that dx needs both residuals of its refinement.
#[test]
fn nearly_dependent_rows_that_are_not_along_the_axes() {
    let d = 1e-11;
    let s = solve(3, Hessian::Matrix(&G), &Problem { a: &[1., 2., 3.], c: Columns::Dense(&[1., 2., 3., 1., 2. + d, 3.]), b: &[1., 1. + 2e-11], me: 2 }, &NONE).unwrap();
    all(&s.x, &[-0.95121951219512195, 2., -0.68292682926829268], 1e-15);
    near(s.sensitivity, 3.1968379219253831397e-4, 1e-9);
    near(s.gap_ratio, 1.9451757431683886774e-5, 1e-9);
    assert_eq!(s.status, Status::Inaccurate);
}

/// (1, 1 + d)x = 4 + d and (1, 1)x = 4, d = 2^-24, x = (3, 1), one multiplier 0 or 1, the other t: G = I in three lines, then G = (3 1; 1 5), where the 0
/// comes out as 4e-31 or -4e-31. Its sign, how the redundant equation is written and its units must not matter. The multiplier 1 is no rounding: it counts,
/// and its side moves so that most of dx cancels (SPEC.md, "What remains").
#[test]
fn a_multiplier_of_zero_moves_no_side() {
    use Status::*;
    let (d, one, tilted) = (2f64.powi(-24), [1., 0., 0., 1.], [3., 1., 1., 5.]);
    for (g, a, first, t, status, want) in [
        (one, [3. - 1048576., 1. - 1048576.], 0., 1048576., Inaccurate, 0.0038136338191968533481),
        (one, [3. - 1024., 1. - 1024.], 0., 1024., Tolerable, 0.0000076364835697519913691),
        (one, [2. - 1048576., -1048576. - d], 1., 1048576., Optimal, 1.1365508906825323517e-10),
        (tilted, [10. - 1048576., 8. - 1048576.], 0., 1048576., Inaccurate, 0.0013587974363371761324),
    ] {
        for s in [1., -1., 2f64.powi(80), -(2f64.powi(80)), 2f64.powi(-80)] {
            let c = [s, s * (1. + d), 1., 1.];
            let r = solve(2, Hessian::Matrix(&g), &Problem { a: &a, c: Columns::Dense(&c), b: &[s * (4. + d), 4.], me: 2 }, &NONE).unwrap();
            assert!(r.status == status && r.x == [3., 1.] && (r.u[0] * s - first).abs() < 1e-29 && r.u[1] == t, "{s:e} {r:?}");
            near(r.sensitivity, want, 1e-6);
        }
    }
}

/// Found by a reviewer: rows 1 and 4 are 13 and 3.9 times row 3, in the second case rows 2 and 4 are 4.8 and 20 times row 1, all but for rounding. An
/// unknown of 1e6 or 1e5 made a wrong point `Optimal`.
#[test]
fn a_large_unknown_excuses_nothing() {
    let unit = |n: usize| (0..n * n).map(|k| (k % (n + 1) == 0) as u8 as f64).collect::<Vec<_>>();
    let c1 = [26., 20.8, -1.17, 0., 0.24, 0., 0., 1., 2., 1.6, -0.09, 0., 7.8, 6.24, -0.351, 0.];
    let c2 = [-0.29, 0.43, 0.1, 0., -1.392, 2.064, 0.48, 0., 0.47, 0., 0., 1., -5.8, 8.6, 2., 0.];
    for (a, c, b, large, x) in [
        ([-1.14, -1.39, 0.11, 1e6], c1, [1.04, 1e6, 0.08, 0.312], 1, [0.25885202722248443233, -0.27091837822201245413, 0.047051658774988200545]),
        ([-0.49, 0.89, 1.09, 1e5], c2, [0.06, 0.288, 1e5, 1.2], 2, [0.10642293906810035842, 0.0056487455197132616487, 0.88433691756272401434]),
    ] {
        let s = solve(4, Hessian::Matrix(&unit(4)), &Problem { a: &a, c: Columns::Dense(&c), b: &b, me: 4 }, &NONE).unwrap();
        assert!(s.status == Status::Inaccurate && s.sensitivity == f64::INFINITY && s.gap_ratio < 1e-10, "{s:?}");
        // without the large unknown and its row: the solution of the decimals
        let left: Vec<usize> = (0..4).filter(|&i| i != large).collect();
        let c: Vec<f64> = left.iter().flat_map(|&i| c[4 * i..4 * i + 3].to_vec()).collect();
        let b: Vec<f64> = left.iter().map(|&i| b[i]).collect();
        let s = solve(3, Hessian::Matrix(&unit(3)), &Problem { a: &a[..3], c: Columns::Dense(&c), b: &b, me: 3 }, &NONE).unwrap();
        assert_eq!((s.status, s.dependent.len()), (Status::Optimal, 2));
        all(&s.x, &x, 1e-12);
    }
}

/// The same with right sides 0 (check/decimals.py): row 3 is 6.18 times row 1, row 4 is 118.8 times. The decimals mean (-0.332, 0.290, 1000000.276); x = 0 satisfies
/// all rows, whose terms vanish there, and was `Optimal`. The rounding shows at G^-1 a.
#[test]
fn right_sides_of_zero_excuse_nothing() {
    let c = [0.95, 1.09, 0., 0.83, 0., 1., 5.8709999999999996, 6.7362, 0., 112.85999999999999, 129.49200000000002, 0.];
    let p = Problem { a: &[-1.18, -0.42, 1e6], c: Columns::Dense(&c), b: &[0., 1e6, 0., 0.], me: 4 };
    let s = solve(3, Hessian::Matrix(&[1., 0., 0., 0., 1., 0., 0., 0., 1.]), &p, &NONE).unwrap();
    assert!(s.status == Status::Inaccurate && s.sensitivity > 0.1, "{s:?}");
}

/// By hand: w, b'w and the radius b'w / sum |(C w)_j|; and equations that depend on others.
#[test]
fn certificates_and_dependent_equations() {
    let two = Hessian::Matrix(&[1., 0., 0., 1.]);
    let run = |c: &[f64], b: &[f64], me| solve(2, two, &Problem { a: &[0., 0.], c: Columns::Dense(c), b, me }, &NONE).unwrap();
    // x_1 + x_2 >= 1, -x_1 - (1 - 2^-50) x_2 >= -1 + 2^-20: w = (1, 1), b'w = 2^-20, C w = (0, 2^-50)
    let (d, e) = (2f64.powi(-50), 2f64.powi(-20));
    let s = run(&[1., 1., -1., -1. + d], &[1., e - 1.], 0);
    let c = s.certificate.unwrap();
    assert_eq!(s.status, Status::Infeasible);
    all(&c.w, &[1., 1.], 1e-15);
    near(c.margin, e, 1e-9); // 1e-16 beside terms of 1
    assert!(c.radius <= 1073741824. && c.radius > 0.99 * 1073741824., "{}", c.radius);
    // 2 x_1 + x_2 = 1 and 4 x_1 + 2 x_2 = 3 or 1: w = (-1, 1/2) or (1, -1/2), C w = 0
    for (side, w) in [(3., [-1., 0.5]), (1., [1., -0.5])] {
        let s = run(&[2., 1., 4., 2.], &[1., side], 2);
        let c = s.certificate.unwrap();
        assert_eq!((s.status, &c.w[..], c.margin, c.radius), (Status::Infeasible, &w[..], 0.5, f64::INFINITY));
    }
    let s = run(&[2., 1., 4., 2., 0., 0., 1., 1.], &[1., 2., 0., 1.], 4);
    assert_eq!((s.status, &s.dependent[..], &s.active[..], &s.x[..]), (Status::Optimal, &[1, 2][..], &[0, 3][..], &[0., 1.][..]));
    // 0 >= 3 and 0 = -3
    for (side, w, me) in [(3., 1., 0), (-3., -1., 1)] {
        let c = run(&[0., 0.], &[side], me).certificate.unwrap();
        assert_eq!((&c.w[..], c.margin, c.radius), (&[w][..], 3., f64::INFINITY));
    }
}

/// Rows that nearly depend on others, two opposite pairs that contradict each other by 2e-12. After a failed final check a constraint entered that was in the
/// working set already: `active` was [2, 5, 0, 0], and the stationarity of the returned u 2.5e-11. By hand: rows 0 and 1 are opposite, w = (1, 1, 0, ...).
#[test]
#[rustfmt::skip]
fn no_constraint_enters_twice() {
    let c = [2.59, 0.74, -1.2, -0.23, -2.59, -0.74, 1.2, 0.23, 0.93, 2.03, -1.47, -0.27, 0.465, 1.015, -0.735, -0.135, 0.2325, 0.5075000000009999, -0.3675, -0.0675, -4.45, -4.8, 4.1400000002, 0.77, -0.2325, -0.5075000000009999, 0.3675, 0.0675, -2.48, 0.85, 0.02, -1.26];
    let b = [5.0, -4.999999999998, -1.0, -0.500000001, -0.25000000050099996, -3.0000000002, 0.25000000030099995, 6.0];
    let g = [1., 0., 0., 0., 0., 1., 0., 0., 0., 0., 1., 0., 0., 0., 0., 1.];
    let s = solve(4, Hessian::Matrix(&g), &Problem { a: &[0., 0., -1.67, -2.04], c: Columns::Dense(&c), b: &b, me: 0 }, &NONE).unwrap();
    let mut set = s.active.clone();
    set.sort_unstable();
    set.dedup();
    assert!(s.status == Status::Infeasible && set.len() == s.active.len() && s.stationarity < 1e-15, "{s:?}");
    let w = s.certificate.unwrap();
    assert_eq!((&w.w[..], w.margin, w.radius), (&[1., 1., 0., 0., 0., 0., 0., 0.][..], 5.0 - 4.999999999998, f64::INFINITY));
}

/// By hand: the limit reached while an equation that x satisfies already was still to enter.
#[test]
fn a_feasible_point_at_the_limit() {
    let p = Problem { a: &[1., 1.], c: Columns::Dense(&[1., 1.]), b: &[2.], me: 1 };
    let run = |k| solve(2, Hessian::Matrix(&[1., 0., 0., 1.]), &p, &Options { max_changes: Some(k), ..NONE }).unwrap();
    let s = run(0);
    assert_eq!((s.status, &s.x[..], &s.active[..], s.violation, s.objective, s.gap), (Status::Limit, &[1., 1.][..], &[][..], 0., -1., 0.));
    assert_eq!((run(1).status, run(1).active), (Status::Optimal, vec![0]));
}

/// Nearly dependent constraints (check/exact.py, `near`) on which the method goes round in circles: the default limit is 1000 + 20 (3 + 4).
#[test]
#[rustfmt::skip]
fn the_default_limit() {
    let g = [3.2236685331469257, -1.3338198816610112, 0.3878925598818528, -1.3338198816610112, 5.724954770601305, -2.1783714027264076, 0.3878925598818528, -2.1783714027264076, 1.3541685744632919];
    let c = [0.42350779275342865, 1.1168876508158325, -1.1808788180105136, 0.16454019541342155, -1.0615749271313346, 0.4186487322897707, 0.09534071084633908, 0.3864639570492112, 1.5588703238481763, -0.08227009770670457, 0.5307874635656705, -0.20932436614488498];
    let p = Problem { a: &[-12.07509655564683, 4.136674949204025, -13.43567385173112], c: Columns::Dense(&c), b: &[-0.3287147158701808, -0.5486008302087202, -2.522508927091192, 0.2743004151043601], me: 2 };
    let counts = |max_changes| {
        let s = solve(3, Hessian::Matrix(&g), &p, &Options { max_changes, ..NONE }).unwrap();
        assert_eq!(s.status, Status::Limit);
        s.added + s.dropped
    };
    let all = counts(None);
    assert!(all == counts(Some(1140)) && all > counts(Some(1130)) && all < counts(Some(1150)));
}

/// A factor, or a matrix, too nearly singular for residuals in doubled precision is refused: g_jj (G^-1)_jj above 1e24 for some j.
#[test]
fn factors_too_nearly_singular() {
    let bad = |n: usize, l: &[f64], a: &[f64], c: &[f64], b: &[f64]| solve(n, Hessian::Factor(l), &Problem { a, c: Columns::Dense(c), b, me: 0 }, &NONE).unwrap_err();
    let pivot = |pivot| Error::NotPositiveDefinite { pivot };
    // a reviewer's inputs; the first was `Optimal` with an objective of 5e33 where x = 0 is feasible
    assert_eq!(bad(2, &[7., 3., 0., 2e-16], &[5., -1.], &[5., 4.], &[-1.]), pivot(1));
    assert_eq!(bad(2, &[4., 4e17, 0., 5.], &[-5., -9.], &[5., -3.], &[0.]), pivot(1));
    assert_eq!(bad(3, &[3., 3., -5e16, 0., 4., 3., 0., 0., 3.], &[-8., 8., 4.], &[-7., -3., 8.], &[-8.]), pivot(2));
    assert_eq!(bad(2, &[6., -4., 0., 2e-15], &[-6., 4.], &[1., -8.], &[4.]), pivot(1));
    let factored = |l: &[f64]| Factored::new(l.len().isqrt(), Hessian::Factor(l), None).map(|_| ());
    for k in 15..=17 {
        let t = 10f64.powi(k);
        assert_eq!(factored(&[7., 3., 0., 9. / t]), Err(pivot(1)), "{k}");
        assert_eq!(factored(&[4., t, 0., 5.]), Err(pivot(1)), "{k}");
        assert_eq!(factored(&[1., 2., 3., 0., 1. / t, 4., 0., 0., 5.]), Err(pivot(1)), "{k}");
    }
    // L = (1 0; 1 d): 1 + 1 / d^2, by hand; in any units of the two unknowns, and beside others
    for (d, want) in [(1.0001e-12, Ok(())), (0.9999e-12, Err(pivot(1)))] {
        for (p, q) in [(1., 1.), (2f64.powi(100), 2f64.powi(-100)), (2f64.powi(-100), 2f64.powi(100))] {
            assert_eq!(factored(&[p, q, 0., q * d]), want, "{d:e} {p:e}");
        }
        assert_eq!(factored(&[1e40, 0., 0., 0., 1., 1., 0., 0., d]), want.map_err(|_| pivot(2)), "{d:e}");
    }
    // units alone, or a small entry that stands alone in its row, make nothing singular
    assert_eq!(factored(&[1e45, 0., 0., 0., 1e-45, 0., 0., 0., 1.]), Ok(()));
    assert_eq!(factored(&[1., 0., 5., 0., 1e-45, 0., 0., 0., 1.]), Ok(()));
    // later columns of the inverse overflow
    assert_eq!(factored(&[1e-50, 1e50, 0., 0., 0., 1e-50, 1e50, 0., 0., 0., 1e-50, 1e50, 0., 0., 0., 1e-50]), Err(pivot(1)));
    // no pivot is small here: 1 on the diagonal of L and -1 below, G in integers. Block 42 is the first above 1e24 (check/fixed.py), as a matrix too
    let n = 60;
    let l: Vec<f64> = (0..n * n).map(|k| if k / n == k % n { 1. } else { -1. }).collect();
    let g: Vec<f64> = (0..n * n).map(|k| { let (i, j) = (k / n, k % n); i.min(j) as f64 + if i == j { 1. } else { -1. } }).collect();
    assert_eq!(factored(&l), Err(pivot(41)));
    assert_eq!(Factored::new(n, Hessian::Matrix(&g), None).map(|_| ()), Err(pivot(41)));
}

/// The largest g_jj (G^-1)_jj is 6.8e23 here, just inside the limit.
#[test]
fn a_factor_at_the_limit() {
    let l = [7., 3., 0., 2f64.powi(-38)];
    let s = solve(2, Hessian::Factor(&l), &Problem { a: &[5., -1.], c: Columns::Dense(&[5., 4.]), b: &[-1.], me: 0 }, &NONE).unwrap();
    assert_eq!((s.status, &s.active[..]), (Status::Optimal, &[0][..]));
    all(&s.x, &[0.82248520710059169758, -1.2781065088757397330], 0.);
    all(&s.u, &[1.6923076923076922906], 0.);
    all(&s.unconstrained, &[1.0177181644714990501e23, -2.3746757171001644503e23], 3e-16);
    near(s.objective, -3.5414201183431960178, 3e-16);
    near(s.gap, 3.8012374232881508297e-11, 1e-3); // SPEC.md, "Condition"
    near(s.gap_ratio, 9.3823798624462509685e-12, 1e-3);
    near(s.sensitivity, 7.3445523167510355356e-10, 1e-3);
    let s = solve(2, Hessian::Factor(&l), &Problem { a: &[5., -1.], c: Columns::Dense(&[]), b: &[], me: 0 }, &NONE).unwrap();
    assert_eq!((s.status, s.active.len()), (Status::Tolerable, 0));
    all(&s.x, &[1.0177181644714990056e23, -2.3746757171001644024e23], 0.);
    near(s.objective, -3.7316332683214548471e23, 3e-16);
    near(s.gap, 140737500339053.96939, 1e-3);
    near(s.gap_ratio, 3.7714719057148889728e-10, 1e-3);
}

#[test]
fn errors_and_limits() {
    let p = Problem { a: &A, c: Columns::Dense(&C), b: &B, me: 1 };
    let run = |g: &[f64], p: &Problem| solve(3, Hessian::Matrix(g), p, &NONE).unwrap_err();
    let with = |at: usize, v: f64| {
        let mut g = G;
        g[at] = v;
        g
    };
    let stop = || true;
    // a problem that doesn't fit, for a G factored before
    assert_eq!(Factored::new(3, Hessian::Matrix(&G), None).unwrap().solve(&Problem { me: 5, ..p }, &NONE).unwrap_err(), Error::Dimension);
    let cancelled = solve(3, Hessian::Matrix(&G), &p, &Options { cancel: Some(&stop), ..NONE }).unwrap_err();
    let ptr = Columns::Csc { colptr: &[0, 1, 2, 3, 4], rowind: &[0, 1, 2, 3], values: &[1.; 4] };
    for (got, want, text) in [
        (run(&G, &Problem { me: 5, ..p }), Error::Dimension, "array lengths do not match the dimensions"),
        (Factored::new(MAX_N + 1, Hessian::Factor(&[]), None).unwrap_err(), Error::TooLarge, "problem too large"),
        (run(&with(3, f64::NAN), &p), Error::NotFinite, "input contains NaN or an infinity"),
        (run(&with(0, 1.1e100), &p), Error::Range, "nonzero input outside 1e-100 to 1e100, sizes in a and b more than 1e140 apart, or a result outside the range of f64"),
        (run(&G, &Problem { c: ptr, ..p }), Error::Sparse, "malformed sparse matrix"),
        // four values, three rows
        (run(&G, &Problem { c: Columns::Csc { colptr: &[0, 1, 2, 3, 4], rowind: &[0, 1, 2], values: &[1.; 4] }, ..p }), Error::Dimension, "array lengths do not match the dimensions"),
        (run(&with(3, 2.1), &p), Error::NotSymmetric { row: 0, col: 1 }, "G is not symmetric at (0, 1)"),
        (run(&with(8, 1.), &p), Error::NotPositiveDefinite { pivot: 2 }, "G is not positive definite: pivot 2"),
        (cancelled, Error::Cancelled, "cancelled"),
    ] {
        assert_eq!((got, got.to_string().as_str()), (want, text));
    }
    // n eps stays below 1e-11
    assert!(MAX_N as f64 * f64::EPSILON < 1e-11 && MAX_N as f64 * f64::EPSILON > 0.99e-11);
    assert_eq!((MIN_ABS, MAX_ABS, MAX_SPREAD), (1e-100, 1e100, 1e140));
    // one unknown too many, and matrices that don't have the entries their sizes ask for: refused before anything is read
    let b = vec![0.; 100_000];
    let big = Problem { a: &vec![0.; MAX_N], c: Columns::Dense(&[]), b: &b, me: 0 };
    assert_eq!(solve(MAX_N, Hessian::Matrix(&[]), &big, &NONE).unwrap_err(), Error::Dimension);
    assert_eq!(solve(MAX_N, Hessian::Matrix(&[]), &Problem { b: &[], ..big }, &NONE).unwrap_err(), Error::Dimension);
    assert_eq!(solve(MAX_N + 1, Hessian::Matrix(&[]), &Problem { a: &vec![0.; MAX_N + 1], b: &[], ..big }, &NONE).unwrap_err(), Error::TooLarge);
    assert_eq!(format!("{:?}", Factored::new(3, Hessian::Matrix(&G), None).unwrap()), "Factored { n: 3 }");
}

/// sum x = 1, c'x = 0, and k c'x = 0 with one rounding, k = 100 or 3, G = I, a = 0 (SPEC.md, `dependent`): stated in this order the rounding decides x, or
/// no x is found, and `dependent` doesn't name it. Without the second statement, or with the two before the sum, x is right.
#[test]
fn an_equation_with_side_zero_stated_again() {
    let unit = Hessian::Matrix(&[1., 0., 0., 0., 1., 0., 0., 0., 1.]);
    for (c, d, status, x) in [
        ([0.19, 0.57, -0.04], [19., 56.99999999999999, -4.], Some(Status::Inaccurate), [0.39655778011942393872, -0.083948015454864771007, 0.68739023533544083229]),
        ([-0.78, -0.04, -0.73], [-78., -4., -73.], None, [-0.064412395244591728791, 1.0533034496199571196, 0.011108945624634609191]),
        ([0., 0.2, 0.7], [0., 0.6000000000000001, 2.0999999999999996], Some(Status::Inaccurate), [0.67948717948717951181, 0.44871794871794870481, -0.12820512820512821662]),
        ([0., 0.5, 0.4], [0., 1.5, 1.2000000000000002], None, [0.97619047619047620180, -0.095238095238095219214, 0.11904761904761901741]),
    ] {
        let run = |rows: &[[f64; 3]], b: &[f64]| solve(3, unit, &Problem { a: &[0.; 3], c: Columns::Dense(rows.as_flattened()), b, me: b.len() }, &NONE);
        match (run(&[[1.; 3], c, d], &[1., 0., 0.]), status) {
            (Ok(s), Some(t)) => assert!(s.status == t && s.active == [0, 1, 2] && s.dependent.is_empty() && s.sensitivity == f64::INFINITY, "{s:?}"),
            (r, _) => assert_eq!(r.map(|s| s.status), Err(Error::Range)),
        }
        for (s, left) in [(run(&[[1.; 3], c], &[1., 0.]).unwrap(), 0), (run(&[c, d, [1.; 3]], &[0., 0., 1.]).unwrap(), 1)] {
            assert_eq!((s.status, s.dependent.len()), (Status::Optimal, left));
            all(&s.x, &x, 1e-15);
        }
    }
}

/// Two normals 6e-14 apart: `sensitivity` is refined to a part of the size of its first step, not of itself, and is 15 % too large here. Far below its limit.
#[test]
fn a_sensitivity_that_is_not_sharp() {
    let c = [0.5, 6., 0.5, 6.000000000000057];
    let s = solve(2, Hessian::Matrix(&[3., 6., 6., 18.]), &Problem { a: &[1., -72.00000000000045], c: Columns::Dense(&c), b: &[6.5, 6.500000000000057], me: 2 }, &NONE).unwrap();
    assert_eq!((s.status, s.active.len()), (Status::Optimal, 2));
    near(s.sensitivity, 5.9950232210852628330e-15, 0.2);
    // 1e-14 apart: the change of the multipliers is so large that dx is right only with it in two words
    let c = [-6., -6., -5.999999999999988, -6.];
    let s = solve(2, Hessian::Matrix(&[16., -4., -4., 65.]), &Problem { a: &[9., -1.], c: Columns::Dense(&c), b: &[1., 1.0000000000000373], me: 2 }, &NONE).unwrap();
    assert_eq!((s.status, s.active.len()), (Status::Inaccurate, 2));
    near(s.sensitivity, 0.49430233376856122347, 1e-4);
}

/// w = (1, 3/4, 1/2) gives C w = 0 exactly, but its products are rounded on the way: the radius is finite, from the allowance for that. b'w = 5.25, by hand.
#[test]
fn a_finite_radius_though_the_vector_is_exact() {
    let t = 0.1 * 2f64.powi(-30);
    let c = [-t, -2. * t, 2. * t, 2. * t, -t, t];
    let s = solve(2, Hessian::Matrix(&[1., -1., -1., 5.]), &Problem { a: &[3., -1.], c: Columns::Dense(&c), b: &[1., 3., 4.], me: 2 }, &NONE).unwrap();
    let w = s.certificate.unwrap();
    assert_eq!((s.status, &w.w[..], w.margin), (Status::Infeasible, &[1., 0.75, 0.5][..], 5.25));
    assert!(w.radius > 1e30 && w.radius < f64::INFINITY, "{:e}", w.radius);
}

/// The factor of the Hilbert matrix, l_ij = sqrt(2 j + 1) (i!)^2 / ((i - j)! (i + j + 1)!) (check/fixed.py multiplies it out in fractions): n = 18 is accepted, but
/// with the equation sum x = 1 the answer is no longer `Optimal`; n = 19 is refused.
#[test]
fn hilbert_factors() {
    let factor = |n: usize| {
        let f: Vec<f64> = (0..2 * n).scan(1., |t, k| { *t *= k.max(1) as f64; Some(*t) }).collect();
        (0..n * n).map(|k| { let (j, i) = (k / n, k % n); if i < j { 0. } else { ((2 * j + 1) as f64).sqrt() * (f[i] / f[i - j]) * (f[i] / f[i + j + 1]) } }).collect::<Vec<f64>>()
    };
    let run = |n: usize| solve(n, Hessian::Factor(&factor(n)), &Problem { a: &vec![0.; n], c: Columns::Dense(&vec![1.; n]), b: &[1.], me: 1 }, &NONE).map(|s| s.status);
    assert_eq!((run(12), run(15), run(18)), (Ok(Status::Optimal), Ok(Status::Tolerable), Ok(Status::Inaccurate)));
    assert_eq!(run(19), Err(Error::NotPositiveDefinite { pivot: 18 }));
}
