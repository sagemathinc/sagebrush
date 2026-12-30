//! Fixed numbers for every public function and every output field, small and fast: the merge runs only `cargo test`.
//! `numbers` was computed by check/fixed.py (exact rationals; 60-digit arithmetic for the iterates), which shares nothing with
//! src/. The other expected values are worked out by hand in the comments.
#[allow(dead_code)]
mod numbers;

use numbers::*;
use sagebrush_lp_ipm::*;

const INF: f64 = f64::INFINITY;
const POS: (f64, f64) = (0.0, INF);
const FREE: (f64, f64) = (-INF, INF);

fn lp(a: &[&[f64]], c: &[f64], rows: &[(f64, f64)], cols: &[(f64, f64)]) -> Lp {
    let (mut ptr, mut row, mut val) = (vec![0], vec![], vec![]);
    for j in 0..c.len() {
        for (i, r) in a.iter().enumerate().filter(|(_, r)| r[j] != 0.0) {
            row.push(i);
            val.push(r[j]);
        }
        ptr.push(row.len());
    }
    let (rl, ru) = rows.iter().copied().unzip();
    let (l, u) = cols.iter().copied().unzip();
    Lp { m: a.len(), n: c.len(), ptr, row, val, c: c.to_vec(), rl, ru, l, u }
}

/// The program MIXED of check/fixed.py: every kind of row and of column.
fn mixed() -> Lp {
    lp(
        &[&[1.0, 2.0, 0.0, 0.0, 0.0, 4.0, 1.0], &[0.0, 40.0, 24.0, 0.0, 8.0, 0.0, 0.0], &[0.25, 0.0, 0.0, 0.125, 0.0, 0.0, 0.0625], &[3.0, 0.0, -1.0, 0.0, 1.0, 1.0, 0.0], &[1.0; 7], &[0.0; 7]],
        &[3.0, 5.0, -2.0, 1.0, 4.0, 7.0, 6.0],
        &[(10.0, 10.0), (24.0, INF), (-INF, 2.0), (-6.0, 9.0), FREE, (-1.0, INF)],
        &[POS, (0.0, 3.0), FREE, (-5.0, INF), (-INF, 6.0), (1.5, 1.5), (0.5, INF)],
    )
}

fn run(p: &Lp, opt: Options) -> Solution {
    solve(p, &opt, &|| false).expect("an answer")
}

#[track_caller]
fn near(got: &[f64], want: &[f64], tol: f64) {
    assert_eq!(got.len(), want.len());
    assert!(got.iter().zip(want).all(|(g, w)| (g - w).abs() <= tol * (1.0 + w.abs())), "\n{got:?}\n{want:?}");
}

#[track_caller]
fn relative(got: f64, want: f64) {
    assert!((got - want).abs() <= 1e-9 * want.abs(), "{got:e} {want:e}");
}

#[test]
fn every_measure() {
    for (x, y, m, z) in [(POINT0_X, POINT0_Y, POINT0_M, POINT0_Z), (POINT1_X, POINT1_Y, POINT1_M, POINT1_Z), (POINT2_X, POINT2_Y, POINT2_M, POINT2_Z)] {
        let (g, gz) = measure(&mixed(), &x, &y);
        near(&[g.primal, g.dual, g.primal_residual, g.dual_residual, g.gap, g.norm_b, g.norm_c, g.worst()], &m, 1e-14);
        near(&gz, &z, 0.0);
    }
    // `worst` takes each of the three in turn, relative to 1 + its norm
    let m = Measures { primal: -3.0, dual: 0.0, primal_residual: 6.0, dual_residual: 8.0, gap: 4.0, norm_b: 1.0, norm_c: 3.0 };
    assert_eq!(m.worst(), 3.0);
    assert_eq!(Measures { dual_residual: 20.0, ..m }.worst(), 5.0);
    assert_eq!(Measures { gap: 28.0, ..m }.worst(), 7.0);
}

#[test]
fn the_bounds_for_rounding_errors() {
    // a x = the sum as computed: only its error bound is left as the violation (and the same for z on an infinite bound)
    let p = lp(&[&SUM_A], &[0.0; 4], &[(SUM[0], SUM[0])], &[FREE; 4]);
    relative(measure(&p, &SUM_X, &[0.0]).0.primal_residual, SUM[1]);
    let a: Vec<[f64; 1]> = SUM_A.iter().map(|&v| [v]).collect();
    let a: Vec<&[f64]> = a.iter().map(|r| &r[..]).collect();
    let m = measure(&lp(&a, &[SUM[0]], &[(0.0, 0.0); 4], &[FREE]), &[0.0], &SUM_X).0;
    assert!(m.dual_residual > 0.0 && m.dual_residual < 4.0 * SUM[1], "{m:?}");
    // sums that cancel to 2^-110: the bound is most of the value and of the gap
    let t = 2f64.powi(-54);
    let col = [1.0, t, -1.0, -t, t * t / 4.0];
    let rows: Vec<Vec<f64>> = (0..5).map(|i| (0..6).map(|j| if j == 0 { col[i] } else { f64::from(j == 1 + i) - f64::from(j == 1 + (i + 1) % 5) }).collect()).collect();
    let rows: Vec<&[f64]> = rows.iter().map(|r| &r[..]).collect();
    let mut bounds = [POS; 5];
    bounds[0].0 = 2f64.powi(-110);
    let p = lp(&rows, &[0.0; 6], &bounds, &[(-4.0, 4.0); 6]);
    relative(farkas(&p, &[1.0; 5]).value, RING[1]);
    relative(measure(&p, &[0.0; 6], &[1.0; 5]).0.gap, RING[2]);
    // the same column with the bounds -4 and 1: z is 0 up to its error, which can press on either, and the larger one counts. Value: 2^-110 less that
    let p = Lp { l: vec![-4.0; 6], u: vec![1.0; 6], ..p };
    relative(farkas(&p, &[1.0; 5]).value, RING[1]);
    // z = 2^-54 - 2^-54 (1 - 2^-45) = 2^-99 on an infinite bound, by hand: one correction of 2^-54 in a sum of 4 products gives the bound
    // 4 * 4 * 2^-53 * 2^-54 = 2^-103 (and 2^-52 of z), so 17 * 2^-103 in all
    let q = lp(&[&[1.0], &[t], &[-1.0], &[-t * (1.0 - 2f64.powi(-45))]], &[0.0], &[POS; 4], &[FREE]);
    relative(farkas(&q, &[1.0; 4]).residual, 17.0 * 2f64.powi(-103));
    relative(measure(&q, &[0.0], &[1.0; 4]).0.dual_residual, 17.0 * 2f64.powi(-103));
    // round 2, check review: the gap isn't below the exact one either. The objectives 1 and -2^-60 are exact, 1 + 2^-60 is rounded
    let g = measure(&lp(&[&[0.0]], &[1.0], &[(-2f64.powi(-60), INF)], &[POS]), &[1.0], &[1.0]).0;
    assert!(g.primal == 1.0 && g.dual == -2f64.powi(-60) && g.gap > 1.0 && g.gap < 1.0 + 1e-14, "{g:?}");
}

#[test]
fn the_values_of_certificates() {
    let p = mixed();
    for k in [1.0, 4.0, 2f64.powi(-1000)] {
        let c = farkas(&p, &FARKAS.map(|v| v * k));
        near(&[c.value, c.residual], &FARKAS_M, 1e-14);
        let d = ray(&p, &RAY.map(|v| v * k));
        near(&[d.value, d.residual], &RAY_M, 1e-14);
        assert!(!c.passes && !d.passes);
    }
}

/// Each of the three tests decides alone, a little on either side of its 1e-8.
#[test]
fn the_limits_of_certificates() {
    let rows = |a: [f64; 2], b: [f64; 2]| lp(&[&[a[0]], &[a[1]]], &[0.0], &[(b[0], INF), (b[1], INF)], &[FREE]);
    let cols = |a: [f64; 2], c: [f64; 2]| lp(&[&a], &[-c[0], -c[1]], &[(0.0, 0.0)], &[POS, POS]);
    let cases = [
        // 1. |w| against the 2 of its terms: w = 1.9e-8, 2.1e-8; the value is 200
        ([1.0, -(1.0 - 1.9e-8)], [100.0, 100.0], true),
        ([1.0, -(1.0 - 2.1e-8)], [100.0, 100.0], false),
        // 2. the value against the 2 of its terms: 2.1e-8, 1.9e-8; w = 0
        ([1.0, -1.0], [1.0, -(1.0 - 2.1e-8)], true),
        ([1.0, -1.0], [1.0, -(1.0 - 1.9e-8)], false),
        // 3. w = 1e-8 against the value 1.1 or 0.9
        ([1.0, -(1.0 - 1e-8)], [1.1, 0.0], true),
        ([1.0, -(1.0 - 1e-8)], [0.9, 0.0], false),
    ];
    for (a, b, want) in cases {
        assert_eq!(farkas(&rows(a, b), &[1.0, 1.0]).passes, want, "farkas {a:?} {b:?}");
        assert_eq!(ray(&cols(a, b), &[1.0, 1.0]).passes, want, "ray {a:?} {b:?}");
    }
    // the least value, 1e-290
    for (v, want) in [(2e-290, true), (5e-291, false)] {
        assert_eq!(farkas(&lp(&[&[1.0]], &[0.0], &[(-INF, -v)], &[POS]), &[-1.0]).passes, want);
        assert_eq!(ray(&lp(&[&[0.0]], &[-v], &[FREE], &[POS]), &[1.0]).passes, want);
    }
}

#[test]
fn the_optimum_with_every_kind_of_bound() {
    let s = run(&mixed(), Options { eps: 1e-10, ..Options::default() });
    assert_eq!(s.status, Status::Optimal);
    near(&s.x, &BEST_X, 1e-8);
    near(&s.y, &BEST_Y, 1e-8);
    near(&s.z, &BEST_Z, 1e-8);
    near(&[s.measures.primal, s.measures.dual], &[BEST[0]; 2], 1e-9);
    near(&[s.measures.norm_b, s.measures.norm_c], &POINT0_M[5..7], 1e-14);
    assert!(s.certificate.is_empty() && s.measures.worst() <= 1e-10);
    assert_eq!(s.factorisations, s.iterations + 1);
}

/// The starting point and four steps of Mehrotra's method, scaling included; and the same with x, y, c and all bounds negated, where
/// lower and upper bounds change places.
#[test]
fn the_iterates() {
    let p = mixed();
    let neg = |v: &[f64]| v.iter().map(|v| -v).collect::<Vec<f64>>();
    let mirror = Lp { c: neg(&p.c), rl: neg(&p.ru), ru: neg(&p.rl), l: neg(&p.u), u: neg(&p.l), ..p.clone() };
    for (k, x, y) in [(0, STEP0_X, STEP0_Y), (1, STEP1_X, STEP1_Y), (2, STEP2_X, STEP2_Y), (3, STEP3_X, STEP3_Y), (4, STEP4_X, STEP4_Y)] {
        let o = Options { max_iter: k, ..Options::default() };
        let (s, t) = (run(&p, o), run(&mirror, o));
        assert_eq!((s.status, t.status), (Status::Numerical, Status::Numerical));
        for (gx, gy) in [(s.x, s.y), (neg(&t.x), neg(&t.y))] {
            near(&gx, &x, 1e-12);
            near(&gy, &y, 1e-12);
        }
    }
}

/// The same where the starting x lies outside its bounds, below and (mirrored) above them.
#[test]
fn the_iterates_from_a_start_outside() {
    for s in [1.0, -1.0] {
        let bounds = if s > 0.0 { POS } else { (-INF, 0.0) };
        let p = lp(&[&[1.0, -40.0, 0.0, 3.0], &[2.0, 1.0, 5.0, 0.0]], &[s, 2.0 * s, 3.0 * s, s], &[(4.0 * s, 4.0 * s), (3.0 * s, 3.0 * s)], &[bounds; 4]);
        let r = run(&p, Options { max_iter: 2, ..Options::default() });
        near(&r.x, &OUTSIDE_X.map(|v| v * s), 1e-12);
        near(&r.y, &OUTSIDE_Y.map(|v| v * s), 1e-12);
    }
}

#[test]
fn the_tolerance_and_the_counts() {
    for (eps, k) in ITERATIONS {
        let s = run(&mixed(), Options { eps, ..Options::default() });
        assert_eq!((s.status, s.iterations, s.factorisations), (Status::Optimal, k, k + 1), "{eps:e}");
        // as many iterations as needed are enough, one less isn't
        assert_eq!(run(&mixed(), Options { eps, max_iter: k, ..Options::default() }).status, Status::Optimal);
        assert_eq!(run(&mixed(), Options { eps, max_iter: k - 1, ..Options::default() }).status, Status::Numerical);
    }
    let s = run(&mixed(), Options { eps: 1e-2, ..Options::default() });
    near(&s.x, &LOOSE_X, 1e-10);
    near(&s.y, &LOOSE_Y, 1e-10);
    // the last step's centring target is at its floor, 1e-3 of what the gap test needs: x_2 z_2 is that much
    let s = run(&mixed(), Options { eps: 1e-5, ..Options::default() });
    assert!((s.x[1] / FLOOR_X[1] - 1.0).abs() < 1e-3, "{:e} {:e}", s.x[1], FLOOR_X[1]);
    let o = Options::default();
    assert_eq!((o.eps, o.max_iter, o.memory), (1e-8, 200, 2_147_483_648));
    for (eps, ok) in [(1e-12, true), (0.99e-12, false), (1e-2, true), (1.01e-2, false)] {
        assert_eq!(solve(&mixed(), &Options { eps, ..o }, &|| false).err(), if ok { None } else { Some(Error::Option("eps")) });
    }
    assert!(solve(&mixed(), &Options { max_iter: 10_000, ..o }, &|| false).is_ok());
}

/// One column over half of the m rows makes L full there (k^2 stored entries); over more than half it is kept apart, and L is
/// diagonal. Rows with nothing in common give m.
#[test]
fn the_size_of_the_factor_and_the_cap() {
    let m = 60;
    // (two columns over half of the rows each)
    let full = Lp { m: 2 * m, n: 2, ptr: vec![0, m, 2 * m], row: (0..2 * m).collect(), val: vec![1.0; 2 * m], c: vec![1.0; 2], rl: vec![1.0; 2 * m], ru: vec![1.0; 2 * m], l: vec![0.0; 2], u: vec![INF; 2] };
    let s = run(&full, Options::default());
    assert_eq!((s.status, s.factor_entries), (Status::Optimal, 2 * m * m));
    near(&s.x, &[1.0; 2], 1e-7);
    let one = Lp { m, n: 1, ptr: vec![0, m], row: (0..m).collect(), val: vec![1.0; m], c: vec![1.0], rl: vec![1.0; m], ru: vec![1.0; m], l: vec![0.0], u: vec![INF] };
    let s = run(&one, Options::default());
    assert_eq!((s.status, s.factor_entries), (Status::Optimal, m));
    near(&s.x, &[1.0], 1e-7);
    let err = |memory| solve(&full, &Options { memory, ..Options::default() }, &|| false).err();
    assert_eq!(err(16 * m * m), Some(Error::TooLarge)); // (L alone would fit)
    assert_eq!(err(64 << 20), None);
    // the work space alone (SPEC.md: about 1.2 MB)
    let small = |memory| solve(&one, &Options { memory, ..Options::default() }, &|| false).err();
    assert_eq!((small(1_150_000), small(1_300_000)), (Some(Error::TooLarge), None));
    let apart = Lp { m, n: m, ptr: (0..=m).collect(), c: vec![1.0; m], l: vec![0.0; m], u: vec![INF; m], ..one };
    assert_eq!(run(&apart, Options::default()).factor_entries, m);
    // a column of more than 10 sqrt(m) entries is kept out of the factor: with m = 400 one of 201, not one of 200
    // (200 full columns are stored as a block of 192 with 200 rows and one of 8 with 8)
    for (k, entries) in [(200, 192 * 200 + 8 * 8 + 200), (201, 400)] {
        let p = Lp { m: 400, n: 401, ptr: (0..=400).chain([400 + k]).collect(), row: (0..400).chain(0..k).collect(), val: vec![1.0; 400 + k], c: vec![1.0; 401], rl: vec![1.0; 400], ru: vec![1.0; 400], l: vec![0.0; 401], u: vec![INF; 401] };
        let s = run(&p, Options::default());
        // cheapest: the long column at 1, the rows it doesn't meet by their own
        assert_eq!(s.status, Status::Optimal);
        near(&[s.measures.primal], &[1.0 + (400 - k) as f64], 1e-7);
        assert_eq!(s.factor_entries, entries);
    }
}

#[test]
fn programs_settled_by_one_row_or_column() {
    // rows 0 and 1 are fine, row 2 lies above all its activities (1 - 3 = -2 at most 2 1 - 3 0 = 2 < 5), row 3 below (0 > -1)
    let cols = [(0.0, 1.0), POS, (-4.0, -3.0), FREE];
    let p = lp(&[&[1.0, 1.0, 0.0, 1.0], &[1.0, 0.0, 0.0, 0.0], &[2.0, -3.0, 0.0, 0.0]], &[1.0, 2.0, 3.0, 0.0], &[(1.0, 1.0), (0.0, 1.0), (5.0, INF)], &cols);
    let s = run(&p, Options::default());
    assert_eq!((s.status, s.iterations, s.factorisations, s.factor_entries), (Status::PrimalInfeasible, 0, 0, 0));
    assert_eq!((s.certificate.clone(), s.x, s.y, s.z), (vec![0.0, 0.0, 1.0], vec![0.0, 0.0, -3.0, 0.0], vec![0.0; 3], vec![1.0, 2.0, 3.0, 0.0]));
    assert_eq!((s.measures.primal, s.measures.dual), (-9.0, -12.0)); // 3 * -3; 3 * -4
    // y = 1 on the row: 5 - (2 * 1) = 3, z = (-2, 3)
    let c = farkas(&p, &s.certificate);
    assert_eq!((c.value, c.residual, c.passes), (3.0, 0.0, true));
    let q = lp(&[&[1.0, 1.0, 0.0, 1.0], &[2.0, 1.0, 0.0, 0.0]], &[0.0; 4], &[FREE, (-INF, -1.0)], &cols);
    let s = run(&q, Options::default());
    assert_eq!((s.status, s.iterations, s.certificate), (Status::PrimalInfeasible, 0, vec![0.0, -1.0]));
    // columns without entries: both ways to infinity, and those that only look so
    for (c, col, d) in [(2.0, FREE, -1.0), (-2.0, POS, 1.0), (2.0, (-INF, 3.0), -1.0)] {
        let s = run(&lp(&[&[1.0, 0.0]], &[1.0, c], &[(1.0, INF)], &[POS, col]), Options::default());
        assert_eq!((s.status, s.iterations, s.certificate), (Status::DualInfeasible, 0, vec![0.0, d]));
    }
    for (c, col, v) in [(2.0, POS, 1.0), (-2.0, (-INF, 3.0), -5.0)] {
        let s = run(&lp(&[&[1.0, 0.0]], &[1.0, c], &[(1.0, INF)], &[POS, col]), Options::default());
        assert_eq!(s.status, Status::Optimal);
        near(&[s.measures.primal], &[v], 1e-7);
    }
}

/// Rows (columns) that miss by a rounding, then one that settles the program: that one is found, in one go.
#[test]
fn near_misses_do_not_hide_the_row_that_settles() {
    let k = 100;
    let mut p = Lp { m: k, n: k, ptr: (0..=k).collect(), row: (0..k).collect(), val: vec![3.0; k], c: vec![1.0; k], rl: vec![0.3; k], ru: vec![0.3; k], l: vec![0.1; k], u: vec![0.1; k] };
    (p.rl[70], p.ru[70]) = (0.25, 0.25);
    let s = run(&p, Options::default());
    assert_eq!((s.status, s.iterations), (Status::PrimalInfeasible, 0));
    assert!((0..k).all(|i| s.certificate[i] == if i == 70 { -1.0 } else { 0.0 }));
    let mut c = vec![-1e-300; k];
    c[70] = -1e-280;
    let p = Lp { m: 0, n: k, ptr: vec![0; k + 1], c, l: vec![0.0; k], u: vec![INF; k], ..Lp::default() };
    let s = run(&p, Options::default());
    assert_eq!((s.status, s.iterations, s.certificate[70]), (Status::DualInfeasible, 0, 1.0));
}

/// Round 2, F1: m rows that miss their bounds by one rounding cost m passes over the program (a minute here), and nothing asked
/// `cancel`. Now it's a fraction of a second.
#[test]
fn near_misses_cost_no_square() {
    let m = 40_000;
    let c = vec![1.0; m];
    let fixed = Lp { m, n: m, ptr: (0..=m).collect(), row: (0..m).collect(), val: vec![3.0; m], c: c.clone(), rl: vec![0.3; m], ru: vec![0.3; m], l: vec![0.1; m], u: vec![0.1; m] };
    let (l, u) = (vec![0.0; m], (0..m).map(|j| [0.1, 0.7][j % 2]).collect());
    let pairs = Lp { m: m / 2, n: m, ptr: (0..=m).collect(), row: (0..m).map(|j| j / 2).collect(), val: vec![1.0; m], c, rl: vec![0.8; m / 2], ru: vec![INF; m / 2], l: l.clone(), u };
    let empty = Lp { m: 1, n: m, ptr: vec![0; m + 1], c: vec![-1e-300; m], rl: vec![-INF], ru: vec![INF], l, u: vec![INF; m], ..Lp::default() };
    for (p, want) in [(fixed, 0.1 * m as f64), (pairs, 0.4 * m as f64), (empty, 0.0)] {
        let t = std::time::Instant::now();
        let (last, gap) = (std::cell::Cell::new(0.0), std::cell::Cell::new(0.0f64));
        let ask = || {
            let now = t.elapsed().as_secs_f64();
            gap.set(gap.get().max(now - last.replace(now)));
            false
        };
        let s = solve(&p, &Options::default(), &ask).expect("an answer");
        assert_eq!(s.status, Status::Optimal);
        near(&[s.measures.primal], &[want], 1e-7);
        println!("{:?}, longest time between two questions {:.3} s", t.elapsed(), gap.get());
        assert!(gap.get() < 5.0 && t.elapsed().as_secs() < 30);
    }
}

/// Round 2, F2: z = c - A'y overflows on a column fixed at 0, which shows in no bound.
#[test]
fn an_infinite_z_is_not_optimal() {
    for (a, c) in [(1e308, 4.0), (1.7e308, 2.0), (1e300, 1e9), (1e200, 4.0)] {
        let p = lp(&[&[1.0, a]], &[c, 1.0], &[(1.0, 1.0)], &[POS, (0.0, 0.0)]);
        let s = run(&p, Options::default());
        assert!(s.status != Status::Optimal || s.z.iter().all(|v| v.is_finite()), "{a:e}: {s:?}");
        assert_eq!(s.status == Status::Optimal, a == 1e200);
        let m = measure(&p, &[1.0, 0.0], &[c]).0;
        assert_eq!(m.dual_residual == INF && m.worst() == INF, a != 1e200, "{m:?}");
    }
}

/// The examples of SPEC.md for what the tolerances let pass.
#[test]
fn what_the_tolerances_let_pass() {
    let a: &[f64] = &[1.0, 1.0];
    let near = |c: &[f64], d: f64| run(&lp(&[a, a], c, &[(1.0, INF), (-INF, 1.0 - d)], &[POS, POS]), Options::default()).status;
    assert_eq!(near(&[1.0, 1.0], 1e-8), Status::Optimal);
    assert_eq!(near(&[0.0, 0.0], 1e-8), Status::Numerical);
    assert_eq!(near(&[1.0, 1.0], 1e-4), Status::PrimalInfeasible);
    // infeasible by 4, beside a right-hand side of 1e9 (with a cost on x1; without one the first iterates show a Farkas vector) or 1e20, and without it
    let row: &[f64] = &[0.0, 1.0, 1.0];
    for (b, c, want) in [(1e9, 1.0, Status::Optimal), (1e9, 0.0, Status::PrimalInfeasible), (1e20, 0.0, Status::Optimal)] {
        let s = run(&lp(&[&[1.0, 0.0, 0.0], row, row], &[c, 1.0, 1.0], &[(b, b), (5.0, INF), (-INF, 1.0)], &[POS; 3]), Options::default());
        assert!(s.status == want && s.measures.primal_residual > 1.0, "{s:?}");
    }
    assert_eq!(run(&lp(&[a, a], &[1.0, 2.0], &[(5.0, INF), (-INF, 1.0)], &[POS, POS]), Options::default()).status, Status::PrimalInfeasible);
}

#[test]
fn the_input_checks_and_the_messages() {
    assert_eq!(check(&mixed()), Ok(()));
    let bad = |f: &dyn Fn(&mut Lp)| {
        let mut p = mixed();
        f(&mut p);
        check(&p).expect_err("an error").to_string()
    };
    assert_eq!(bad(&|p| p.ptr[7] = 1), "sizes disagree: ptr, row, val");
    assert_eq!(bad(&|p| p.ptr[1] = 9), "sizes disagree: ptr decreases");
    assert_eq!(bad(&|p| p.c.clear()), "sizes disagree: c, l, u");
    assert_eq!(bad(&|p| p.ru.clear()), "sizes disagree: rl, ru");
    assert_eq!(bad(&|p| p.row[0] = 6), "sizes disagree: a row index");
    assert_eq!(bad(&|p| p.row[1] = 0), "sizes disagree: a row repeated in a column");
    assert_eq!(bad(&|p| p.val[3] = INF), "not a finite number in A");
    assert_eq!(bad(&|p| p.c[3] = INF), "not a finite number in c");
    assert_eq!(bad(&|p| p.l[3] = f64::NAN), "not a finite number in the bounds");
    assert_eq!(bad(&|p| p.rl[3] = 9.5), "impossible bounds of row 3");
    assert_eq!(bad(&|p| p.u[6] = 0.25), "impossible bounds of column 6");
    assert_eq!(Error::Option("eps").to_string(), "option out of range: eps");
    assert_eq!(Error::TooLarge.to_string(), "the Cholesky factor needs more memory than allowed");
    assert_eq!(Error::Cancelled.to_string(), "cancelled");
}

/// min e with |a_0 g_0(t) + a_1 g_1(t) + ... - f(t)| <= e at the points t: two rows a point, and dense columns only.
/// The variables of the fit have the bounds -b and b.
fn fit(t: &[f64], g: &[&dyn Fn(f64) -> f64], f: &dyn Fn(f64) -> f64, b: f64) -> Lp {
    let (m, k) = (t.len(), g.len());
    let mut p = Lp { m: 2 * m, n: k + 1, ptr: vec![0], ..Lp::default() };
    for j in 0..=k {
        for i in 0..2 * m {
            let v = if j < k { g[j](t[i % m]) } else if i < m { 1.0 } else { -1.0 };
            if v != 0.0 {
                p.row.push(i);
                p.val.push(v);
            }
        }
        p.ptr.push(p.row.len());
        p.c.push(if j < k { 0.0 } else { 1.0 });
        p.l.push(if j < k { -b } else { 0.0 });
        p.u.push(if j < k { b } else { INF });
    }
    p.rl = (0..2 * m).map(|i| if i < m { f(t[i]) } else { -INF }).collect();
    p.ru = (0..2 * m).map(|i| if i < m { INF } else { f(t[i - m]) }).collect();
    p
}

/// The best line for a convex or concave f on points from 0 to 1 is parallel to the chord, and its error e is half of the largest
/// distance between f and the chord: where that is attained the error is e, at both ends -e, and three alternating
/// errors prove it (Chebyshev). For t^2 with 201 points: e = 1/8, the line t - 1/8.
#[test]
fn minimax_lines() {
    let s = run(&fit(&(0..=200).map(|i| i as f64 / 200.0).collect::<Vec<_>>(), &[&|_| 1.0, &|t| t], &|t| t * t, INF), Options::default());
    assert_eq!(s.status, Status::Optimal);
    near(&s.x, &[-0.125, 1.0, 0.125], 1e-6);
    for f in [&(|t| t * t) as &dyn Fn(f64) -> f64, &f64::exp, &f64::sqrt] {
        for k in [20, 50, 100, 200, 400, 1000] {
            let t: Vec<f64> = (0..=k).map(|i| i as f64 / k as f64).collect();
            let e = t.iter().map(|&t| (f(0.0) + (f(1.0) - f(0.0)) * t - f(t)).abs()).fold(0.0, f64::max) / 2.0;
            for b in [INF, 100.0] {
                let s = run(&fit(&t, &[&|_| 1.0, &|t| t], f, b), Options::default());
                assert_eq!(s.status, Status::Optimal, "{k} {b} {:?}", s.measures);
                near(&[s.measures.primal], &[e], 2e-8);
            }
        }
    }
}

/// exp on 50 points of [0, 1] by polynomials of degree 5 and 9 in the basis T_j(2t - 1): 100 rows, where 10 sqrt(m) is no less than
/// m. The optimum is that of check/fixed.py (the exchange method in 60 digits).
#[test]
fn minimax_polynomials() {
    let t: Vec<f64> = (0..50).map(|i| i as f64 / 49.0).collect();
    let basis: Vec<Box<dyn Fn(f64) -> f64>> = (0..10).map(|j| Box::new(move |t: f64| (j as f64 * (2.0 * t - 1.0).acos()).cos()) as Box<dyn Fn(f64) -> f64>).collect();
    let basis: Vec<&dyn Fn(f64) -> f64> = basis.iter().map(|b| &**b).collect();
    for (k, f, want) in [(6, &f64::exp as &dyn Fn(f64) -> f64, FIT_EXP5[0]), (10, &|t: f64| (5.0 * t).sin(), FIT_SIN9[0]), (8, &|t: f64| (5.0 * t).sin(), FIT_SIN7[0])] {
        for b in [INF, 100.0] {
            let s = run(&fit(&t, &basis[..k], f, b), Options::default());
            assert_eq!(s.status, Status::Optimal, "{k} {b} {:?}", s.measures);
            near(&[s.measures.primal], &[want], 2e-8);
        }
    }
}

/// Equations in dense columns alone, so that nothing of them is left in the sparse factor: x_1 .. x_4 are fixed by the first 4 of 100
/// equations, each other one has a variable of its own. All of x is known by hand: x = (1, 2, 3, 4), and s_i = the rest >= 0.
#[test]
fn rows_with_dense_columns_only() {
    let (m, k) = (100, 4);
    let a = |i: usize, j: usize| if i < k { f64::from(i == j) + 1.0 } else { 1.0 + ((i * (j + 2)) % 5) as f64 };
    let mut p = Lp { m, n: k, ptr: (0..=k).map(|j| j * m).collect(), row: (0..k * m).map(|t| t % m).collect(), val: (0..k * m).map(|t| a(t % m, t / m)).collect(), c: vec![-1.0, 1.0, -2.0, 0.0], l: vec![-INF; k], u: vec![INF; k], ..Lp::default() };
    let own = |i: usize| (i % 3) as f64;
    p.rl = (0..m).map(|i| (0..k).map(|j| a(i, j) * (j + 1) as f64).sum::<f64>() + if i < k { 0.0 } else { own(i) }).collect();
    p.ru = p.rl.clone();
    for i in k..m {
        p.row.push(i);
        p.val.push(1.0);
        p.ptr.push(p.row.len());
        p.c.push(1.0);
        p.l.push(0.0);
        p.u.push(INF);
        p.n += 1;
    }
    let s = run(&p, Options::default());
    assert_eq!(s.status, Status::Optimal, "{:?}", s.measures);
    near(&s.x, &(1..=k).map(|j| j as f64).chain((k..m).map(own)).collect::<Vec<_>>(), 1e-6);
}

/// A line through t^2 in the basis 1, 2t - 1, once with 0 and once with 6e-17 in the place of 0 at t = 1/2, as a computed cosine
/// gives it. The geometric scaling alone gives those two rows a factor of about 1e8, and the first run fails.
#[test]
fn one_tiny_entry() {
    let t: Vec<f64> = (0..=200).map(|i| i as f64 / 200.0).collect();
    for f in [&(|t| t * t) as &dyn Fn(f64) -> f64, &f64::exp] {
        for tiny in [0.0, 6e-17] {
            let s = run(&fit(&t, &[&|_| 1.0, &|t| if t == 0.5 { tiny } else { 2.0 * t - 1.0 }], f, INF), Options::default());
            let e = t.iter().map(|&t| f(0.0) + (f(1.0) - f(0.0)) * t - f(t)).fold(0.0, f64::max) / 2.0;
            assert_eq!(s.status, Status::Optimal, "{tiny} {:?}", s.measures);
            near(&[s.measures.primal], &[e], 2e-8);
        }
    }
}

/// What the reports say after an overflow, and where the last rounding of `value` shows.
#[test]
fn the_ends_of_the_range() {
    // the exact value is 1 - 1e-400: y = 1 on 1e-200 x >= 1, 0 <= x <= 1e-200; and 1 - 2^-115 for d = 1 with the costs below
    let c = farkas(&lp(&[&[1e-200]], &[0.0], &[(1.0, INF)], &[(0.0, 1e-200)]), &[1.0]);
    assert_eq!((c.value, c.residual, c.passes), (1.0, 0.0, true));
    let t = 2f64.powi(-60);
    let c = ray(&lp(&[], &[-1.0, -t, 2f64.powi(-115), t], &[], &[POS; 4]), &[1.0; 4]);
    assert_eq!((c.value, c.residual, c.passes), (1.0, 0.0, true));
    // z = c - A'y with y_1 = -inf: an infinity, and inf - inf
    let p = lp(&[&[-0.25, -0.25], &[-0.125, 1e300]], &[f64::MAX; 2], &[(-INF, -0.25), (-INF, -0.5)], &[POS, POS]);
    let (m, z) = measure(&p, &[0.0, 0.0], &[-INF, -4.5e97]);
    assert!(z[0] == -INF && z[1].is_nan() && m.dual_residual == INF && m.worst() == INF, "{m:?} {z:?}");
    // both objectives overflow: the gap is NaN, and `worst` is infinite
    let m = measure(&lp(&[&[1.0]], &[1e300], &[(1e300, INF)], &[POS]), &[1e300], &[1e300]).0;
    assert!(m.primal == INF && m.dual == INF && m.gap.is_nan() && m.worst() == INF, "{m:?}");
}
