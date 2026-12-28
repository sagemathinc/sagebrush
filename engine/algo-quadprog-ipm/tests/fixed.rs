//! Fixed numbers for `solve`: every field of the answer, every status that has a number, every option, every refusal. The references are
//! published values, or exact ones from check/exact.py (rational arithmetic), or short sums done by hand in the comment beside them.
//! Only `the_first_steps` and the limits of `few_iterations` are the solver's own numbers; they hold the method, not the answer.
mod common;
use common::*;
use qp_ipm::{needs, solve, Certificate, Csc, Error, Options, Problem, Solution, Status};

fn close(got: &[f64], want: &[f64], tol: f64, what: &str) {
    assert_eq!(got.len(), want.len(), "{what}");
    assert!(got.iter().zip(want).all(|(a, b)| (a - b).abs() <= tol), "{what}: {got:?}, not {want:?}");
}

/// Solves, judges, and compares x, y, z, both objectives, the gap and the residuals (0 at an optimum) with the reference.
fn holds(pr: &Problem, tol: f64, x: &[f64], y: &[f64], z: &[f64], f: f64) -> Solution {
    let s = solve(pr, &Options { tol, ..Options::default() }).unwrap();
    judge(pr, &s, tol).unwrap();
    assert_eq!((s.status, &s.certificate), (Status::Optimal, &Certificate::None));
    let e = 1e3 * tol;
    close(&s.x, x, e, "x");
    close(&s.y, y, e, "y");
    close(&s.z, z, e, "z");
    close(&[s.objective, s.dual_objective, s.gap, s.primal_residual, s.dual_residual], &[f, f, 0.0, 0.0, 0.0], e, "numbers");
    assert!((s.dual_objective - (s.objective - s.gap)).abs() <= 1e-15 * (1.0 + f.abs()));
    s
}

/// check/exact.py, "all kinds of sides": an equation, a row at its upper side, one at its lower side, one between; columns at the lower
/// bound, fixed, inside, free, and at the upper bound without an entry anywhere.
fn all_kinds() -> Problem {
    let p: &[&[f64]] = &[
        &[3.0, 1.0, 2.0, 0.0, 1.0, 0.0, 3.0],
        &[1.0, 10.0, 10.0, 6.0, 4.0, 0.0, 0.0],
        &[2.0, 10.0, 13.0, 6.0, 4.0, 0.0, 2.0],
        &[0.0, 6.0, 6.0, 6.0, 4.0, 0.0, -2.0],
        &[1.0, 4.0, 4.0, 4.0, 6.0, 0.0, -1.0],
        &[0.0; 7],
        &[3.0, 0.0, 2.0, -2.0, -1.0, 0.0, 7.0],
    ];
    let a: &[&[f64]] = &[&[-2.0, 3.0, 0.0, -2.0, 2.0, 0.0, 2.0], &[1.0, 2.0, 1.0, -2.0, 1.0, 0.0, 2.0], &[-1.0, 2.0, -1.0, 0.0, 1.0, 0.0, 3.0], &[-1.0, 1.0, 3.0, -2.0, 2.0, 0.0, -1.0]];
    dense(p, &[-6.0, 9.0, 8.0, 6.0, 4.0, -2.0, 2.0], a, &[2.0, -INF, -1.0, 0.0], &[2.0, 3.0, 8.0, INF], &[0.0, 0.0, 1.0, -INF, -1.0, -1.0, -INF], &[INF, 2.0, 1.0, INF, 4.0, 3.0, INF])
}

fn hs76() -> Problem {
    let p: &[&[f64]] = &[&[2.0, 0.0, -1.0, 0.0], &[0.0, 1.0, 0.0, 0.0], &[-1.0, 0.0, 2.0, 1.0], &[0.0, 0.0, 1.0, 1.0]];
    let a: &[&[f64]] = &[&[1.0, 2.0, 1.0, 1.0], &[3.0, 1.0, 2.0, -1.0], &[0.0, 1.0, 4.0, 0.0]];
    dense(p, &[-1.0, -3.0, 1.0, -1.0], a, &[-INF, -INF, 1.5], &[5.0, 4.0, INF], &[0.0; 4], &[INF; 4])
}

#[test]
fn optima_with_their_multipliers() {
    for tol in [1e-8, 1e-10] {
        holds(&all_kinds(), tol, &[0.0, 0.0, 1.0, -1.0, 0.0, 3.0, 0.0], &[3.0, -6.0, 4.0, 0.0], &[12.0, 8.0, 25.0, 0.0, 0.0, -2.0, 0.0], -0.5);
        // Hock and Schittkowski 76 and 35 (published optima, without the constants; multipliers from check/exact.py)
        let e = 11.0;
        holds(&hs76(), tol, &[3.0 / e, 23.0 / e, 0.0, 6.0 / e], &[-5.0 / e, 0.0, 0.0], &[0.0, 0.0, 19.0 / e, 0.0], -103.0 / 22.0);
        let p: &[&[f64]] = &[&[4.0, 2.0, 2.0], &[2.0, 4.0, 0.0], &[2.0, 0.0, 2.0]];
        let pr = dense(p, &[-8.0, -6.0, -4.0], &[&[1.0, 1.0, 2.0]], &[-INF], &[3.0], &[0.0; 3], &[INF; 3]);
        holds(&pr, tol, &[4.0 / 3.0, 7.0 / 9.0, 4.0 / 9.0], &[-2.0 / 9.0], &[0.0; 3], -80.0 / 9.0);
        // Nocedal and Wright, Example 16.4 (published point; multipliers from check/exact.py)
        let pr = dense(&[&[2.0, 0.0], &[0.0, 2.0]], &[-2.0, -5.0], &[&[1.0, -2.0], &[-1.0, -2.0], &[-1.0, 2.0]], &[-2.0, -6.0, -2.0], &[INF; 3], &[0.0; 2], &[INF; 2]);
        holds(&pr, tol, &[1.4, 1.7], &[0.8, 0.0, 0.0], &[0.0; 2], -6.45);
        // P = 0, check/exact.py, "a linear program (a vertex)"
        let pr = dense(&[], &[-3.0, -5.0], &[&[1.0, 0.0], &[0.0, 2.0], &[3.0, 2.0]], &[-INF; 3], &[4.0, 12.0, 18.0], &[0.0; 2], &[INF; 2]);
        holds(&pr, tol, &[2.0, 6.0], &[0.0, -1.5, -1.0], &[0.0; 2], -36.0);
    }
}

/// Nocedal and Wright, Example 16.2: x = (2, -1, 1), multipliers (3, -2). Equations only: one step, no rounding left to see. The matrix
/// that is factored has order 5 and is full: 5 * 6 / 2 = 15 entries in L.
#[test]
fn equations_in_one_step() {
    let pr = dense(&[&[6.0, 2.0, 1.0], &[2.0, 5.0, 2.0], &[1.0, 2.0, 4.0]], &[-8.0, -3.0, -3.0], &[&[1.0, 0.0, 1.0], &[0.0, 1.0, 1.0]], &[3.0, 0.0], &[3.0, 0.0], &[-INF; 3], &[INF; 3]);
    let s = holds(&pr, 1e-12, &[2.0, -1.0, 1.0], &[3.0, -2.0], &[0.0; 3], -3.5);
    assert_eq!((s.iterations, s.factor_nonzeros), (1, 15));
}

/// P is not convex: x is the point of the bounds nearest to 0, y = z = 0, and every number is a short sum.
/// c = (1, -2): f = (1 + 4)/2 + 2 (1)(-2) + 3 + 2 = 3.5; row 0 is -1, 3 below 2; row 1 is 2, 1 above 1; Pc + q = (0, -1).
/// P = [1 2; 2 1] has v = (-1, 1/2) up to the shift: 1 - 2 + 1/4 = -3/4. [0 2; 2 5]: v = (-1, 2/5), -8/5 + 4/5 = -4/5.
#[test]
fn numbers_at_a_known_point() {
    let pr = dense(&[&[1.0, 2.0], &[2.0, 1.0]], &[3.0, -1.0], &[&[1.0, 1.0], &[2.0, 0.0]], &[2.0, -INF], &[INF, 1.0], &[1.0, -5.0], &[4.0, -2.0]);
    let s = solve(&pr, &Options::default()).unwrap();
    judge(&pr, &s, 1e-8).unwrap();
    assert_eq!((s.status, &s.x[..], &s.y[..], &s.z[..]), (Status::NotConvex, &[1.0, -2.0][..], &[0.0; 2][..], &[0.0; 2][..]));
    assert_eq!([s.objective, s.dual_objective, s.gap, s.primal_residual, s.dual_residual], [3.5, 3.5, 0.0, 3.0, 1.0]);
    assert_eq!((s.iterations, s.factor_nonzeros), (0, 0));
    let vector = |s: &Solution, want: [f64; 2], value: f64| {
        let Certificate::Negative { v, value: t } = &s.certificate else { panic!("{:?}", s.certificate) };
        let sign = v[1].signum();
        close(&[sign * v[0], sign * v[1], *t], &[want[0], want[1], value], 1e-9, "v and v'Pv");
    };
    vector(&s, [-1.0, 0.5], -0.75);
    let s = solve(&dense(&[&[0.0, 2.0], &[2.0, 5.0]], &[0.0; 2], &[], &[], &[], &[-1.0; 2], &[1.0; 2]), &Options::default()).unwrap();
    vector(&s, [-1.0, 0.4], -0.8);
}

/// -x1 + x2^2/2 + 2 x2 with x2 = 3 as a row: d = (1, 0) times a power of two. At a feasible (x1, 3) with y = z = 0 the gap is the
/// residual (-1, 5) times x: 15 - x1; f = 10.5 - x1; their difference is -4.5 for every x1.
#[test]
fn an_exact_ray() {
    let pr = dense(&[&[0.0, 0.0], &[0.0, 1.0]], &[-1.0, 2.0], &[&[0.0, 1.0]], &[3.0], &[3.0], &[0.0, -INF], &[INF; 2]);
    let s = solve(&pr, &Options::default()).unwrap();
    judge(&pr, &s, 1e-8).unwrap();
    assert_eq!(s.status, Status::DualInfeasible);
    let t = s.x[0];
    close(&[s.x[1], s.objective, s.gap, s.dual_objective, s.primal_residual, s.dual_residual], &[3.0, 10.5 - t, 15.0 - t, -4.5, 0.0, 5.0], 1e-7, "numbers");
    assert!(matches!(&s.certificate, Certificate::Ray { d, defect } if *defect == 0.0 && d[0] > 0.5 && d[0] <= 1.0 && d[1] == 0.0), "{:?}", s.certificate);
}

/// x1 = sqrt(2) x2 has no exact solution in f64 of the size of the vector: a ray but for the rounding, d2/d1 = 0.7071...
#[test]
fn a_ray_but_for_rounding() {
    let pr = dense(&[], &[-1.0, 0.0], &[&[1.0, -std::f64::consts::SQRT_2]], &[0.0], &[0.0], &[0.0; 2], &[INF; 2]);
    let s = solve(&pr, &Options::default()).unwrap();
    judge(&pr, &s, 1e-8).unwrap();
    assert_eq!(s.status, Status::NearUnbounded);
    let Certificate::Ray { d, defect } = &s.certificate else { panic!("{:?}", s.certificate) };
    assert!((d[1] / d[0] - std::f64::consts::FRAC_1_SQRT_2).abs() < 1e-13 && *defect > 0.0 && *defect < 1e-13, "{d:?} {defect:e}");
}

/// x1 + x2 >= 3 in the unit square: y = t gives z = (-t, -t), and 3t - 2t = t is left, of which half is stated. No x at all: the radius
/// is infinite. Two rows of a free x that miss each other by 1000 at 1.7e12: y = (t, -t) but for its last digits, so the radius is finite.
#[test]
fn proofs_that_nothing_is_feasible() {
    let pr = dense(&[&[1.0, 0.0], &[0.0, 1.0]], &[0.0; 2], &[&[1.0, 1.0]], &[3.0], &[INF], &[0.0; 2], &[1.0; 2]);
    let s = solve(&pr, &Options::default()).unwrap();
    judge(&pr, &s, 1e-8).unwrap();
    assert_eq!(s.status, Status::PrimalInfeasible);
    let Certificate::Farkas { y, z, margin, radius } = &s.certificate else { panic!("{:?}", s.certificate) };
    let t = y[0];
    assert!(t > 0.5 && t <= 1.0 && *radius == INF);
    close(&[z[0], z[1], *margin], &[-t, -t, 0.5 * t], 1e-15, "z and margin");
    let pr = dense(&[&[1.0]], &[0.0], &[&[1.0], &[1.0]], &[1.7e12, -INF], &[INF, 1.7e12 - 1000.0], &[-INF], &[INF]);
    let s = solve(&pr, &Options::default()).unwrap();
    judge(&pr, &s, 1e-8).unwrap();
    assert_eq!(s.status, Status::InfeasibleWithin);
    let Certificate::Farkas { y, z, margin, radius } = &s.certificate else { panic!("{:?}", s.certificate) };
    assert!((y[0] + y[1]).abs() < 1e-10 && z[0] == 0.0 && *radius >= 1e8 && radius.is_finite());
    assert!((*margin / y[0] - 500.0).abs() < 10.0, "{margin} {y:?}");
}

/// The storage is counted before anything is allocated. Three variables and two equations, all coupled: one block of 5 by 5 = 25 numbers
/// with 15 entries in L; the test of convexity needs a block of 9 with 6 entries.
#[test]
fn the_limit_of_the_factor() {
    let pr = dense(&[&[6.0, 2.0, 1.0], &[2.0, 5.0, 2.0], &[1.0, 2.0, 4.0]], &[-8.0, -3.0, -3.0], &[&[1.0, 2.0, 1.0], &[3.0, 1.0, 1.0]], &[3.0, 0.0], &[3.0, 0.0], &[-INF; 3], &[INF; 3]);
    let with = |max_factor_entries| solve(&pr, &Options { max_factor_entries, ..Options::default() }).map(|s| (s.status, s.factor_nonzeros));
    assert_eq!(with(25), Ok((Status::Optimal, 15)));
    assert_eq!(with(24), Err(Error::TooLarge(25)));
    assert_eq!(with(8), Err(Error::TooLarge(9)));
}

/// What `needs` counts is what `solve` asks for: with it nothing is too large and the answer is the one without a limit, with one number
/// less the problem is too large.
#[test]
fn what_a_problem_needs() {
    let mut r = Rng(5);
    let mut proofs = 0;
    for trial in 0..300 {
        let (n, m) = (1 + r.below(25), r.below(20));
        let fill = [0.05, 0.2, 0.7][trial % 3];
        let b: Vec<f64> = (0..n * n).map(|_| if r.unit() < fill { r.int(3) } else { 0.0 }).collect();
        let a: Vec<f64> = (0..n * m).map(|_| if r.unit() < fill { r.int(4) } else { 0.0 }).collect();
        let square = |i: usize, j: usize| (0..n).map(|k| b[k * n + i] * b[k * n + j]).sum::<f64>();
        let some = |v: f64, on: bool| if on { v } else { INF };
        let pr = Problem {
            p: if trial % 5 == 0 { zeros(n, n) } else { csc(n, n, square) },
            q: (0..n).map(|_| r.int(9)).collect(),
            a: csc(m, n, |i, j| a[i * n + j]),
            rl: (0..m).map(|_| -some(r.int(3) + 3.0, r.unit() < 0.5)).collect(),
            ru: (0..m).map(|_| some(r.int(3) + 3.0, r.unit() < 0.7)).collect(),
            l: (0..n).map(|_| -some(1.0, r.unit() < 0.4)).collect(),
            u: (0..n).map(|_| some(5.0, r.unit() < 0.4)).collect(),
        };
        let o = Options::default();
        let all = solve(&pr, &o).unwrap();
        let k = needs(&pr, &o).unwrap().unwrap();
        assert!(k.numbers <= k.all_numbers && k.rows <= k.all_rows);
        let same = solve(&pr, &Options { max_factor_entries: k.all_numbers, ..o }).unwrap();
        assert_eq!((same.status, same.x, same.y, same.iterations), (all.status, all.x, all.y, all.iterations), "{trial}");
        proofs += (all.status != Status::Optimal) as usize;
        assert!(solve(&pr, &Options { max_factor_entries: k.numbers, ..o }).is_ok());
        if k.numbers > 0 && all.status != Status::PrimalInfeasible {
            assert!(matches!(solve(&pr, &Options { max_factor_entries: k.numbers - 1, ..o }), Err(Error::TooLarge(_))), "{trial}");
        }
    }
    assert!(proofs > 20, "{proofs}");
}

/// Without a value the options are those of SPEC.md; the ends of `tol` are inside.
#[test]
fn options() {
    let o = Options::default();
    assert_eq!((o.tol, o.max_iter, o.max_factor_entries, o.cancel.is_none()), (1e-8, 200, usize::MAX / 8, true));
    for (tol, ok) in [(1e-12, true), (1e-2, true), (0.99e-12, false), (1.01e-2, false)] {
        assert_eq!(solve(&hs76(), &Options { tol, ..o }).err(), if ok { None } else { Some(Error::BadOption("tol")) }, "{tol:e}");
    }
    // no iteration allowed, and a yes to the first question: no claim, and after the second no numbers
    let s = solve(&hs76(), &Options { max_iter: 0, ..o }).unwrap();
    assert_eq!((s.status, s.iterations, &s.certificate), (Status::IterationLimit, 0, &Certificate::None));
    let s = solve(&hs76(), &Options { cancel: Some(&|| true), ..o }).unwrap();
    assert_eq!((s.status, s.iterations, &s.certificate), (Status::Cancelled, 0, &Certificate::None));
}

/// All variables in a unit far below 1: |q_j| is below tol max |P_ij|, so x = c meets the conditions of SPEC.md, and the solver has to go on
/// from there. The first four stopped at x = c or near it at tol 1e-8; 5 and 6 have a finite bound on the other side too. Optima from check/exact.py.
#[test]
fn small_variables() {
    let (i, o) = (INF, 0.0);
    // P, q, l, u in the unit 1; the unit; the optimum, x in that unit
    let cases: [([f64; 3], [f64; 2], [f64; 2], [f64; 2], f64, f64, [f64; 2]); 7] = [
        ([13.0, -8.0, 5.0], [1.0, -2.0], [-i, -i], [o, o], 1e-8, -1.0 / 26.0, [-1.0 / 13.0, 0.0]),
        ([18.0, -15.0, 13.0], [-3.0, 1.0], [-i, -i], [o, o], 1e-7, -1.0 / 26.0, [0.0, -1.0 / 13.0]),
        ([5.0, -4.0, 4.0], [4.0, -1.0], [o, o], [i, i], 1e-8, -0.125, [0.0, 0.25]),
        ([18.0, -3.0, 1.0], [-1.0, -3.0], [-i, -i], [o, -1.0], 1e-9, 61.0 / 18.0, [-1.0 / 9.0, -1.0]),
        ([2.0, 1.0, 1.0], [2.0, -2.0], [-i, -1.0], [i, 1.0], 1e-17, -3.75, [-1.5, 1.0]),
        ([1.0, -2.0, 5.0], [-4.0, -3.0], [-1.0, -i], [1.0, i], 1e-17, -6.0, [1.0, 1.0]),
        // the first one with q / 100: the objective falls by 3.8e-6 only
        ([13.0, -8.0, 5.0], [0.01, -0.02], [-i, -i], [o, o], 1e-8, -1e-4 / 26.0, [-0.01 / 13.0, 0.0]),
    ];
    for (k, (p, q, l, u, c, f, x)) in cases.into_iter().enumerate() {
        for big in [1.0, 1e6] {
            let e = p.map(|v| big * (v / (c * c)));
            let pr = dense(&[&[e[0], e[1]], &[e[1], e[2]]], &q.map(|v| big * (v / c)), &[], &[], &[], &l.map(|v| v * c), &u.map(|v| v * c));
            for tol in [1e-8, 1e-10, 1e-12] {
                let s = solve(&pr, &Options { tol, ..Options::default() }).unwrap();
                judge(&pr, &s, tol).unwrap();
                assert!(s.status == Status::Optimal && (s.objective - big * f).abs() < 1e-7 * (1.0 + (big * f).abs()), "{k} {big:e} {tol:e}: {} {:?}", s.objective, s.x);
                assert!((0..2).all(|j| (s.x[j] / c - x[j]).abs() < 1e-3), "{k} {big:e} {tol:e}: {:?}", s.x);
            }
        }
    }
}

/// The solver's own numbers, so that a changed step, start or corrector is noticed though the answer stays right.
#[test]
fn the_first_steps() {
    for (pr, k, want) in own() {
        let s = solve(&pr, &Options { max_iter: k, ..Options::default() }).unwrap();
        judge(&pr, &s, 1e-8).unwrap();
        let got = [s.objective, s.gap, s.primal_residual, s.dual_residual];
        println!("{k}: {got:?}");
        for (a, b) in got.iter().zip(want) {
            assert!((a - b).abs() <= 1e-6 * (1e-3 + b.abs()), "{k} iterations: {got:?}, not {want:?}");
        }
    }
}
fn own() -> [(Problem, usize, [f64; 4]); 4] {
    [
        (all_kinds(), 0, [3.2184333e+01, 3.2948919e+02, 3.5457270e-01, 1.7593328e+02]),
        (all_kinds(), 1, [5.9614006e+01, 1.6539235e+02, 4.6080275e-02, 2.3897326e+00]),
        (all_kinds(), 3, [1.5961802e+00, 3.0570536e+00, 2.1038726e-14, 9.4210687e-04]),
        (hs76(), 2, [-4.6016184e+00, 1.6312400e-01, 0.0, 7.7329552e-02]),
    ]
}

/// The iterations of today and two more: a method that has lost a part still ends at the right answer, but later.
#[test]
fn few_iterations() {
    let grid = |k: usize| {
        let near = |i: usize, j: usize| (i / k == j / k && i.abs_diff(j) == 1) || i.abs_diff(j) == k;
        Problem { p: csc(k * k, k * k, |i, j| if i == j { 4.0 } else if near(i, j) { -1.0 } else { 0.0 }), q: vec![-0.05; k * k], a: zeros(0, k * k), rl: vec![], ru: vec![], l: vec![-INF; k * k], u: vec![1.0; k * k] }
    };
    for (what, pr, today) in [("all kinds", all_kinds(), 15), ("HS76", hs76(), 11), ("grid", grid(12), 7)] {
        let s = solve(&pr, &Options::default()).unwrap();
        println!("{what}: {}", s.iterations);
        assert!(s.status == Status::Optimal && s.iterations <= today + 2, "{what}: {}", s.iterations);
    }
}

#[test]
fn refusals_in_words() {
    for (e, want) in [
        (Error::Size("ru"), "ru has the wrong size"),
        (Error::Structure("A"), "A is not a valid CSC matrix"),
        (Error::Duplicate { matrix: "P", row: 1, col: 2 }, "P has two entries at (1, 2)"),
        (Error::NotFinite("q"), "q has an entry that is not a finite number"),
        (Error::Range("l"), "l has a number below 1e-150 or above 1e150 in magnitude: rescale the problem, and write infinity for a missing bound"),
        (Error::BadRow(3), "row 3: the sides are crossed or not valid"),
        (Error::BadColumn(4), "column 4: the bounds are crossed or not valid"),
        (Error::NotSymmetric { row: 5, col: 6 }, "P is not symmetric at (5, 6)"),
        (Error::BadOption("tol"), "option tol is out of range"),
        (Error::TooLarge(7), "the factorisation needs 7 numbers or more, above the limit"),
    ] {
        assert_eq!(e.to_string(), want);
    }
    // an empty matrix by default: no rows, no columns, and without `colptr` not a valid one
    let c = Csc::default();
    assert_eq!((c.nrows, c.ncols, c.colptr.len()), (0, 0, 0));
    assert_eq!(solve(&Problem { p: c.clone(), q: vec![], a: c, rl: vec![], ru: vec![], l: vec![], u: vec![] }, &Options::default()).unwrap_err(), Error::Structure("P"));
}
