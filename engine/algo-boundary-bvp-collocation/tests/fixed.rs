//! Fixed numbers for every public function and output field. Those in `fixed_data` come from tools/fixed.py, a separate
//! calculation with 50 digits; closed forms are named where they are used.
mod fixed_data;
use bvp_collocation::*;
use fixed_data::*;

type P<'a> = FnProblem<'a, ()>;

fn close(what: &str, got: &[f64], want: &[f64], tol: f64) {
    assert_eq!(got.len(), want.len(), "{what}");
    for (i, (a, b)) in got.iter().zip(want).enumerate() {
        assert!((a - b).abs() <= tol * (1.0 + b.abs()), "{what}[{i}]: {a:e}, wanted {b:e}");
    }
}
/// The same with a purely relative tolerance.
fn ratio(what: &str, got: &[f64], want: &[f64], tol: f64) {
    assert_eq!(got.len(), want.len(), "{what}");
    for (i, (a, b)) in got.iter().zip(want).enumerate() {
        assert!((a - b).abs() <= tol * b.abs(), "{what}[{i}]: {a:e}, wanted {b:e}");
    }
}

/// Runs one mesh and compares everything `solve` returns, then `estimate_error`.
fn compare(name: &str, c: &mut P, guess: &Guess, o: Options, want: &Fixed) -> Solution {
    let o = Options { max_meshes: 1, ..o };
    let s = solve(c, guess, &o).unwrap();
    assert_eq!((s.newton_converged, s.converged()), (want.solved, want.converged), "{name}");
    assert_eq!(s.status, if want.converged { Status::Converged } else { Status::IterationLimit }, "{name}");
    let k = s.counters;
    assert_eq!([k.meshes, k.rhs_calls, k.rhs_points, k.bc_calls, k.jac_points, k.factorizations, k.solves], want.counters, "{name}");
    assert_eq!((s.x(), s.n(), s.rtol_used, s.norm()), (guess.x(), 2, o.rtol, o.norm), "{name}");
    close(name, s.y(), want.y, 1e-10);
    close(name, s.yp(), want.yp, 1e-9);
    close(name, s.p(), want.p, 1e-11);
    assert!((s.max_bc - want.max_bc).abs() < 1e-11, "{name}: {:e} {:e}", s.max_bc, want.max_bc);
    ratio(name, s.residuals(), want.residuals, 1e-8);
    assert_eq!(s.max_residual(), s.residuals().iter().copied().fold(0.0, f64::max), "{name}");
    for w in want.points.chunks(6) {
        let (y, d) = s.eval_region(w[0], w[1] as usize).unwrap();
        close(name, &[y, d].concat(), &w[2..], 1e-10);
        if s.regions() == 1 {
            let (y, d) = s.eval(w[0], Outside::Extrapolate).unwrap();
            close(name, &[y, d].concat(), &w[2..], 1e-10);
        }
    }
    if !want.cubic.is_empty() {
        close(name, &s.piecewise_cubic(), want.cubic, 1e-9);
    }
    if !want.error.is_empty() {
        let e = estimate_error(c, &s, &o).unwrap().unwrap();
        ratio("error of p", &e.p, want.error_p, 1e-6);
        ratio("max_relative", &[e.max_relative], &[want.error_max], 1e-6);
        close("error of y", &e.y, want.error, 1e-6 * want.error_max);
    }
    s
}

const MESH: [f64; 5] = [0.0, 0.25, 0.5625, 0.75, 1.0];

/// y1' = y2 + p x, y2' = x - p exp(y1) + y1 y2/2; y1(0) = 1, y1(1) = 3/4, p y2(0) + y2(1) + p^2/4 = 0, with all
/// derivatives. `back`: on the decreasing mesh, where the first end is x = 1.
fn param<'a>(back: bool) -> P<'a> {
    P::new(
        |x, y, p, _, f| { f[0] = y[1] + p[0] * x; f[1] = x - p[0] * y[0].exp() + y[1] * y[0] / 2.0; Ok(()) },
        move |a, b, p, g| {
            let (a, b) = if back { (b, a) } else { (a, b) };
            g.copy_from_slice(&[a[0] - 1.0, b[0] - 0.75, a[1] * p[0] + b[1] + p[0] * p[0] / 4.0]);
            Ok(())
        },
    )
    .with_rhs_jac(|x, y, p, _, dy, dp| {
        dy.copy_from_slice(&[0.0, -p[0] * y[0].exp() + y[1] / 2.0, 1.0, y[0] / 2.0]);
        dp.copy_from_slice(&[x, -y[0].exp()]);
        Ok(())
    })
    .with_bc_jac(move |a, b, p, da, db, dp| {
        let (a, da, db) = if back { (b, db, da) } else { (a, da, db) };
        da.copy_from_slice(&[1.0, 0.0, 0.0, 0.0, 0.0, p[0]]);
        db.copy_from_slice(&[0.0, 1.0, 0.0, 0.0, 0.0, 1.0]);
        dp.copy_from_slice(&[0.0, 0.0, a[1] + p[0] / 2.0]);
        Ok(())
    })
}

#[test]
fn a_parameter_with_both_weights_and_norms() {
    let guess = Guess::constant(MESH.to_vec(), &[1.0, 0.0], vec![0.5]).unwrap();
    let m = Options { rtol: 1e-9, atol: vec![2e-9, 5e-9], ..Options::bvp4c(2) };
    let s = compare("bvp4c", &mut param(false), &guess, m.clone(), &PARAM_BVP4C);
    assert_eq!((s.regions(), s.norm()), (1, IntervalNorm::L2));
    let o = Options { rtol: 1e-9, ..Options::solve_bvp() };
    assert_eq!(compare("solve_bvp", &mut param(false), &guess, o, &PARAM_SOLVE_BVP).norm(), IntervalNorm::Rms);
    compare("max, rms", &mut param(false), &guess, Options { rtol: 0.05, atol: vec![0.02], norm: IntervalNorm::Rms, ..Options::bvp4c(2) }, &PARAM_LOOSE_MAX_RMS);
    let o = Options { rtol: 0.01, norm: IntervalNorm::L2, typical_y: vec![20.0, 0.5], typical_p: vec![8.0], ..Options::solve_bvp() };
    compare("1 + |f|, l2", &mut param(false), &guess, o, &PARAM_LOOSE_ONE_L2);
    let back = Guess::constant(MESH.iter().rev().copied().collect(), &[1.0, 0.0], vec![0.5]).unwrap();
    compare("decreasing", &mut param(true), &back, m, &PARAM_DECREASING);
}

#[test]
fn difference_quotients_give_the_same_solution() {
    // without the derivatives: the same discrete solution, more points
    let guess = Guess::constant(MESH.to_vec(), &[1.0, 0.0], vec![0.5]).unwrap();
    let mut full = param(false);
    let mut plain = P::new(
        |x, y, p, _, f| full.rhs(&Points { x: &[x], y, p, region: 0 }, f),
        |a, b, p, g| param(false).bc(a, b, p, g),
    );
    let s = solve(&mut plain, &guess, &Options { rtol: 1e-9, max_meshes: 1, ..Options::solve_bvp() }).unwrap();
    close("y", s.y(), PARAM_SOLVE_BVP.y, 1e-10);
    close("p", s.p(), PARAM_SOLVE_BVP.p, 1e-10);
    // 2 regions' ends of 2 components and p, one bc call each, for every matrix
    let k = s.counters;
    assert_eq!((k.jac_points, k.rhs_points), (0, (k.bc_calls - 5 * k.factorizations) * 9 + 8 + 27 * k.factorizations));
}

#[test]
fn two_regions_and_complex_pairs() {
    // y1' = -3 y2 + r x, y2' = 3 y1 - (r + 1) y2^2/4 in region r; a jump at 1/2
    let mk = || {
        P::new(
            |x, y, _, r, f| { f[0] = -3.0 * y[1] + r as f64 * x; f[1] = 3.0 * y[0] - (r + 1) as f64 * y[1] * y[1] / 4.0; Ok(()) },
            |a, b, _, g| { g.copy_from_slice(&[a[0] - 1.0, a[2] - b[0] / 2.0, a[3] - b[1] - 1.0, b[2] + b[3] - 0.5]); Ok(()) },
        )
        .with_rhs_jac(|_, y, _, r, d, _| { d.copy_from_slice(&[0.0, 3.0, -3.0, -((r + 1) as f64) * y[1] / 2.0]); Ok(()) })
        .with_bc_jac(|_, _, _, da, db, _| {
            da.fill(0.0);
            db.fill(0.0);
            (da[0], da[2 * 4 + 1], da[3 * 4 + 2]) = (1.0, 1.0, 1.0);
            (db[1], db[4 + 2], db[2 * 4 + 3], db[3 * 4 + 3]) = (-0.5, -1.0, 1.0, 1.0);
            Ok(())
        })
    };
    let guess = Guess::constant(vec![0.0, 0.25, 0.5, 0.5, 0.625, 1.0], &[1.0, 1.0], vec![]).unwrap();
    let o = Options { rtol: 1e-9, ..Options::solve_bvp() };
    let s = compare("pairs", &mut mk(), &guess, Options { complex_pairs: true, ..o.clone() }, &PAIRS_REGIONS);
    assert_eq!(s.regions(), 2);
    // `eval` at the interface: the mean of the two limits, which are nodes 2 and 3
    let (y, d) = s.eval(0.5, Outside::Refuse).unwrap();
    let mean = |v: &[f64]| [(v[4] + v[6]) / 2.0, (v[5] + v[7]) / 2.0];
    close("mean", &y, &mean(PAIRS_REGIONS.y), 1e-10);
    close("mean slope", &d, &mean(PAIRS_REGIONS.yp), 1e-10);
    compare("pairs, max", &mut mk(), &guess, Options { complex_pairs: true, rtol: 1e-9, atol: vec![3e-9], ..Options::bvp4c(2) }, &PAIRS_REGIONS_MAX);
    compare("parts", &mut mk(), &guess, o, &PARTS_REGIONS);
}

#[test]
fn a_full_singular_matrix() {
    // S = [-2 4; 1 -2] with kernel (2, 1), y1' = cos x - y1 y2, y2' = y1 + x y2^2 on [1, 2]; S y(1) = 0, y1(2) = 1
    let mk = || {
        P::new(
            |x, y, _, _, f| { f[0] = x.cos() - y[0] * y[1]; f[1] = y[0] + x * y[1] * y[1]; Ok(()) },
            |a, b, _, g| { g.copy_from_slice(&[a[0] - 2.0 * a[1], b[0] - 1.0]); Ok(()) },
        )
        .with_rhs_jac(|x, y, _, _, d, _| { d.copy_from_slice(&[-y[1], 1.0, -y[0], 2.0 * x * y[1]]); Ok(()) })
        .with_bc_jac(|_, _, _, da, db, _| { da.copy_from_slice(&[1.0, 0.0, -2.0, 0.0]); db.copy_from_slice(&[0.0, 1.0, 0.0, 0.0]); Ok(()) })
    };
    let guess = Guess::constant(vec![1.0, 1.25, 1.5, 2.0], &[1.0, 1.0], vec![]).unwrap();
    let singular_term = Some(vec![-2.0, 1.0, 4.0, -2.0]);
    compare("singular", &mut mk(), &guess, Options { rtol: 1e-9, singular_term: singular_term.clone(), ..Options::solve_bvp() }, &SINGULAR);
    compare("singular, max", &mut mk(), &guess, Options { rtol: 0.1, atol: vec![0.01], singular_term, ..Options::bvp4c(2) }, &SINGULAR_MAX);
}

#[test]
fn the_path_of_newtons_method() {
    // y'' = c0 y + c1 y' + c2 y^3 + c3 sin(c4 x) + c5 y y', y(0) = c6, y(1) = c7: steps down to 1/16, the second try with
    // steps down to 1/64, and a problem that both tries give up. Number of matrices and trials, and the last iterate.
    let run = |name: &str, c: [f64; 8], typical_y: Vec<f64>, want: &Fixed| {
        let mut p = P::new(
            |x, y, _, _, f| { f[0] = y[1]; f[1] = c[0] * y[0] + c[1] * y[1] + c[2] * y[0].powi(3) + c[3] * (c[4] * x).sin() + c[5] * y[0] * y[1]; Ok(()) },
            |a, b, _, g| { g[0] = a[0] - c[6]; g[1] = b[0] - c[7]; Ok(()) },
        )
        .with_rhs_jac(|_, y, _, _, d, _| { d.copy_from_slice(&[0.0, c[0] + 3.0 * c[2] * y[0] * y[0] + c[5] * y[1], 1.0, c[1] + c[5] * y[0]]); Ok(()) })
        .with_bc_jac(|_, _, _, da, db, _| { da.copy_from_slice(&[1.0, 0.0, 0.0, 0.0]); db.copy_from_slice(&[0.0, 1.0, 0.0, 0.0]); Ok(()) });
        let guess = Guess::constant(vec![0.0, 0.125, 0.375, 0.5, 0.75, 1.0], &[0.0, 0.0], vec![]).unwrap();
        compare(name, &mut p, &guess, Options { typical_y, ..Options::solve_bvp() }, want);
    };
    run("damped", [-18.0, 7.0, 19.0, 7.0, 10.0, -8.0, -1.5, -1.5], vec![1.0], &DAMPED);
    // measured in other units than these typical sizes, the steps would be cut differently
    run("damped, sizes", [8.0, 9.0, 18.0, -30.0, 10.0, 0.0, -2.5, -1.0], vec![0.5, 20.0], &DAMPED_SIZES);
    run("second try", [-27.0, -1.0, 12.0, -9.0, 7.0, -4.0, -1.0, -2.5], vec![1.0], &SECOND_TRY);
    run("second try, long", [-26.0, -3.0, 7.0, 15.0, 8.0, -8.0, -1.0, -2.5], vec![1.0], &SECOND_TRY_LONG);
    run("no solution", [-25.0, 0.0, 5.0, -10.0, 10.0, -1.0, -1.5, -0.5], vec![1.0], &NO_SOLUTION);
}

#[test]
fn meshes_after_refinement_and_removal() {
    // y' = 1/(1/50 + (x - 7/10)^2): the residuals depend on the mesh only, so the mesh rule can be followed by hand
    let u: Vec<f64> = (0..33).map(|i| i as f64 / 32.0).collect();
    let coarse = [&u[..9], &[0.5, 1.0][..]].concat();
    let back: Vec<f64> = u[12..].iter().rev().chain(u[..13].iter().rev()).copied().collect();
    for (name, x, norm, rtol, remove_nodes, max_meshes, want) in [
        ("rms", &u, IntervalNorm::Rms, 1e-4, true, 2, MESH_RMS),
        ("l2", &u, IntervalNorm::L2, 3e-5, true, 2, MESH_L2),
        ("coarse", &coarse, IntervalNorm::Rms, 3e-5, true, 4, MESH_COARSE),
        ("coarse, l2", &coarse, IntervalNorm::L2, 1e-4, true, 4, MESH_COARSE_L2),
        ("no removal", &coarse, IntervalNorm::Rms, 3e-5, false, 3, MESH_NO_REMOVAL),
        ("regions", &back, IntervalNorm::Rms, 1e-4, true, 2, MESH_BACK_REGIONS),
    ] {
        let mut c = P::new(|x, _, _, _, f| { f[0] = 1.0 / (0.02 + (x - 0.7).powi(2)); Ok(()) }, |a, b, _, g| { g[0] = a[0]; if g.len() > 1 { g[1] = a[1] - b[0]; } Ok(()) });
        let s = solve(&mut c, &Guess::constant(x.clone(), &[0.0], vec![]).unwrap(), &Options { rtol, norm, remove_nodes, max_meshes, ..Options::solve_bvp() }).unwrap();
        assert_eq!(s.counters.meshes, max_meshes, "{name}");
        close(name, s.x(), want.0, 1e-13);
        ratio(name, s.residuals(), want.1, 1e-6);
    }
}

#[test]
fn defaults() {
    let a = Options::bvp4c(3);
    assert_eq!((a.weight, a.norm, a.rtol, &a.atol[..], a.bc_tol, a.max_nodes, a.max_meshes), (Weight::Max, IntervalNorm::L2, 1e-3, &[1e-6][..], None, 333, 100));
    assert_eq!((a.singular_term, a.remove_nodes, &a.typical_y[..], &a.typical_p[..], a.complex_pairs), (None, true, &[1.0][..], &[1.0][..], false));
    let b = Options::solve_bvp();
    assert_eq!((b.weight, b.norm, b.rtol, b.bc_tol, b.max_nodes, b.max_meshes), (Weight::OnePlus, IntervalNorm::Rms, 1e-3, None, 1000, 100));
    assert_eq!((b.singular_term, b.remove_nodes, &b.typical_y[..], &b.typical_p[..], b.complex_pairs), (None, false, &[1.0][..], &[1.0][..], false));
}

#[test]
fn guesses() {
    // values by hand
    let g = Guess::constant(vec![0.0, 2.0], &[3.0, 4.0], vec![5.0]).unwrap();
    assert_eq!((g.x(), g.y(), g.p()), (&[0.0, 2.0][..], &[3.0, 4.0, 3.0, 4.0][..], &[5.0][..]));
    assert_eq!(g, Guess::new(vec![0.0, 2.0], vec![3.0, 4.0, 3.0, 4.0], vec![5.0]).unwrap());
    // two regions on a decreasing mesh, linear between the nodes of the same region, constant beyond the ends
    let g = Guess::from_fn(vec![4.0, 2.0, 2.0, 0.0], 1, |x, r, y| y[0] = x + 10.0 * r as f64, vec![7.0]).unwrap();
    assert_eq!(g.y(), [4.0, 2.0, 12.0, 10.0]);
    let h = g.resample(vec![5.0, 3.5, 2.0, 2.0, 0.5, -1.0]).unwrap();
    assert_eq!((h.y(), h.p()), (&[4.0, 3.5, 2.0, 12.0, 10.5, 10.0][..], &[7.0][..]));
    assert!(g.resample(vec![4.0, 0.0]).is_err());
}

#[test]
fn extensions_of_a_solution() {
    // the solution PARAM_BVP4C on [0, 1], extended to [-1/4, 3/2]; its cubic there is in PARAM_BVP4C.points
    let w = &PARAM_BVP4C;
    let guess = Guess::constant(MESH.to_vec(), &[1.0, 0.0], vec![0.5]).unwrap();
    let s = solve(&mut param(false), &guess, &Options { rtol: 1e-9, max_meshes: 1, ..Options::bvp4c(2) }).unwrap();
    assert_eq!(s.to_guess(), Guess::new(MESH.to_vec(), s.y().to_vec(), s.p().to_vec()).unwrap());
    let tangent = |t: f64, i: usize| [w.y[i] + t * w.yp[i], w.y[i + 1] + t * w.yp[i + 1]];
    let cubic = |i: usize| [w.points[6 * i + 2], w.points[6 * i + 3]];
    assert_eq!((w.points[12], w.points[18]), (-0.25, 1.5));
    for (e, first, last) in [
        (Extend::Constant, [w.y[0], w.y[1]], [w.y[8], w.y[9]]),
        (Extend::Linear, tangent(-0.25, 0), tangent(0.5, 8)),
        (Extend::Solution, cubic(2), cubic(3)),
        (Extend::Value(vec![8.0, 9.0]), [8.0, 9.0], [8.0, 9.0]),
    ] {
        let g = Guess::extend(&s, -0.25, 1.5, &e, None).unwrap();
        close("x", g.x(), &[&[-0.25], &MESH[..], &[1.5]].concat(), 0.0);
        close("y", g.y(), &[&first, w.y, &last].concat(), 1e-10);
        assert_eq!(g.p(), s.p());
        assert_eq!(Guess::extend(&s, 0.0, 1.0, &e, Some(vec![6.0])).unwrap().p(), [6.0]);
    }
}

#[test]
fn problems_called_directly() {
    let mut c = param(false);
    // two points; the values by hand: exp(0) = 1
    let at = Points { x: &[2.0, 3.0], y: &[0.0, 5.0, 0.0, 7.0], p: &[4.0], region: 0 };
    let (mut f, mut dy, mut dp) = ([0.0; 4], [0.0; 8], [0.0; 4]);
    c.rhs(&at, &mut f).unwrap();
    assert_eq!(f, [13.0, -2.0, 19.0, -1.0]);
    assert!(c.rhs_jac(&at, &mut dy, &mut dp).unwrap());
    assert_eq!((dy, dp), ([0.0, -1.5, 1.0, 0.0, 0.0, -0.5, 1.0, 0.0], [2.0, -1.0, 3.0, -1.0]));
    let mut g = [0.0; 3];
    c.bc(&[3.0, 2.0], &[1.0, 6.0], &[4.0], &mut g).unwrap();
    assert_eq!(g, [2.0, 0.25, 18.0]);
    let (mut da, mut db, mut dg) = ([9.0; 6], [9.0; 6], [9.0; 3]);
    assert!(c.bc_jac(&[3.0, 2.0], &[1.0, 6.0], &[4.0], &mut da, &mut db, &mut dg).unwrap());
    assert_eq!((da, db, dg), ([1.0, 0.0, 0.0, 0.0, 0.0, 4.0], [0.0, 1.0, 0.0, 0.0, 0.0, 1.0], [0.0, 0.0, 4.0]));
    // without closures for the derivatives
    let mut c = P::new(|_, _, _, _, _| Ok(()), |_, _, _, _| Ok(()));
    assert!(!c.rhs_jac(&at, &mut dy, &mut dp).unwrap() && !c.bc_jac(&[], &[], &[], &mut da, &mut db, &mut dg).unwrap());
    // the residuals of fixed ends, those of the start first
    let mut ends = fixed_ends::<()>(vec![Some(1.0), None, Some(2.0)], vec![None, Some(3.0), None], 0).unwrap();
    ends(&[5.0, 6.0, 7.0], &[8.0, 9.0, 10.0], &[], &mut g).unwrap();
    assert_eq!(g, [4.0, 5.0, 6.0]);
}

#[test]
fn boundary_conditions_that_miss_their_tolerance() {
    // y' = 0, y(0)^2 = 2: no double satisfies it; Newton stops within 4 eps of the root, where g is below 4e-15
    let mut c = P::new(|_, _, _, _, f| { f[0] = 0.0; Ok(()) }, |a, _, _, g| { g[0] = a[0] * a[0] - 2.0; Ok(()) });
    let guess = Guess::constant(vec![0.0, 1.0], &[1.0], vec![]).unwrap();
    let s = solve(&mut c, &guess, &Options { bc_tol: Some(1e-16), ..Options::solve_bvp() }).unwrap();
    assert_eq!((s.status, s.converged(), s.newton_converged), (Status::BoundaryTolerance, false, false));
    assert_eq!(s.max_bc, (s.y()[0] * s.y()[0] - 2.0).abs());
    assert!(s.max_bc > 1e-16 && s.max_bc < 4e-15);
    let s = solve(&mut c, &guess, &Options { bc_tol: Some(4e-15), ..Options::solve_bvp() }).unwrap();
    assert!(s.converged() && (s.y()[0] - 2f64.sqrt()).abs() < 2e-15);
}

#[test]
fn boundary_conditions_without_a_solution() {
    // y' = 0, y(0)^2 + 1 = 0: the differential equation is satisfied on every mesh, the condition never; the third mesh ends it
    let mut c = P::new(|_, _, _, _, f| { f[0] = 0.0; Ok(()) }, |a, _, _, g| { g[0] = a[0] * a[0] + 1.0; Ok(()) });
    let s = solve(&mut c, &Guess::constant(vec![0.0, 1.0], &[0.3], vec![]).unwrap(), &Options::solve_bvp()).unwrap();
    assert_eq!((s.status, s.counters.meshes, s.x()), (Status::BoundaryTolerance, 3, &[0.0, 0.25, 0.5, 0.75, 1.0][..]));
    assert!(s.max_bc == s.y()[0] * s.y()[0] + 1.0 && s.max_residual() < 1e-14);
}

#[test]
fn sizes_of_the_difference_steps() {
    // SPEC.md, "Inputs": sqrt(eps) max(|v|, typical v), with sqrt(eps) = 2^-26. y = 3 and p = -5 at the start.
    let e = 2f64.powi(-26);
    for (typical_y, typical_p, y1, p1) in [(1.0, 1.0, 3.0 + 3.0 * e, -5.0 + 5.0 * e), (8.0, 16.0, 3.0 + 8.0 * e, -5.0 + 16.0 * e)] {
        let (in_f, in_g) = (std::cell::RefCell::new(Vec::new()), std::cell::RefCell::new(Vec::new()));
        let mut c = P::new(
            |_, y, p, _, f| { in_f.borrow_mut().push((y[0], p[0])); f[0] = p[0] * y[0]; Ok(()) },
            |a, b, p, g| { in_g.borrow_mut().push((a[0], b[0], p[0])); g[0] = a[0] - 1.0; g[1] = b[0] - 2.0; Ok(()) },
        );
        let guess = Guess::constant(vec![0.0, 1.0], &[3.0], vec![-5.0]).unwrap();
        let o = Options { typical_y: vec![typical_y], typical_p: vec![typical_p], max_meshes: 1, ..Options::solve_bvp() };
        assert!(solve(&mut c, &guess, &o).is_ok());
        // f: both nodes and the midpoint, then for the first matrix the nodes with y and with p changed
        assert_eq!(in_f.borrow()[3..7], [(y1, -5.0), (y1, -5.0), (3.0, p1), (3.0, p1)]);
        assert_eq!(in_g.borrow()[1..4], [(y1, 3.0, -5.0), (3.0, y1, -5.0), (3.0, 3.0, p1)]);
    }
}

#[test]
fn texts_of_the_errors() {
    let text = |e: Error<String>| e.to_string();
    assert_eq!(text(Error::Invalid("abc")), "abc");
    assert_eq!(text(Error::TooLarge), "the problem is too large");
    assert_eq!(text(Error::NonFinite { x: Some(0.5) }), "the right-hand side is not finite at x = 0.5 for the initial guess");
    assert_eq!(text(Error::NonFinite { x: None }), "the boundary conditions are not finite for the initial guess");
    assert_eq!(text(Error::User("mine".into())), "mine");
}

#[test]
fn no_size_is_refused() {
    // sizes that were once over a limit of ours: the first call of f ends the runs
    for (n, k) in [(2200, 0), (1, 6700)] {
        let mut c = FnProblem::<u8>::new(|_, _, _, _, _| Err(7), |_, _, _, _| Err(8));
        let guess = Guess::constant(vec![0.0, 1.0], &vec![0.0; n], vec![0.0; k]).unwrap();
        assert_eq!(solve(&mut c, &guess, &Options::bvp4c(1)).unwrap_err(), Error::User(7));
    }
    // more values than an array can have
    assert!(Guess::from_fn(vec![0.0, 1.0], usize::MAX / 16, |_, _, _| (), vec![]).is_err());
}

#[test]
fn mesh_by_mesh() {
    // `advance` until it gives no next mesh is `solve`, and a stop at any question ends the call
    let new = || P::new(
        |x, y, p, _, f| { f[0] = y[1]; f[1] = -p[0] * p[0] * y[0] - y[1] * (5.0 * x).sin(); Ok(()) },
        |a, b, p, g| { g[0] = a[0]; g[1] = b[0]; g[2] = a[1] - p[0]; Ok(()) },
    );
    let x: Vec<f64> = (0..7).map(|i| f64::from(i) / 6.0).collect();
    let guess = Guess::from_fn(x, 2, |x, _, y| { y[0] = (6.0 * x).sin(); y[1] = 6.0 * (6.0 * x).cos(); }, vec![6.0]).unwrap();
    for o in [Options { rtol: 1e-7, ..Options::solve_bvp() }, Options { rtol: 1e-7, ..Options::bvp4c(1) }] {
        let whole = solve(&mut new(), &guess, &o).unwrap();
        let asked = std::cell::Cell::new(0usize);
        let run = |most: usize| {
            asked.set(0);
            let stop = || { asked.set(asked.get() + 1); asked.get() > most };
            let (mut c, mut stage) = (new(), Stage::new(guess.clone()));
            loop {
                let (s, next) = advance(&mut c, stage, &o, &stop)?;
                match next {
                    Some(n) => stage = n,
                    None => return Ok::<_, Error<()>>(s),
                }
            }
        };
        let s = run(usize::MAX).unwrap();
        assert!(whole.converged() && whole.counters.meshes > 2);
        assert_eq!((s.x(), s.y(), s.yp(), s.p(), s.residuals(), s.counters, s.status), (whole.x(), whole.y(), whole.yp(), whole.p(), whole.residuals(), whole.counters, whole.status));
        let all = asked.get();
        for most in 0..all {
            assert_eq!(run(most).unwrap_err(), Error::Stopped);
            assert_eq!(asked.get(), most + 1);
        }
    }
}
