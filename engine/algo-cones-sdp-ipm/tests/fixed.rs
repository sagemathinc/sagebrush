//! Fixed numbers for every public function and every field of the output, with the options that change them. Sources:
//! `fixed_values.rs` is computed by check/fixed.py (a second implementation, 50 digits); the other numbers are closed forms
//! or a few operations in rationals, as said beside them. Only the three counts of iterations are our own output.
mod common;
mod fixed_values;
use common::*;
use nu_cone_sdp_ipm::*;

fn near(got: f64, want: f64, rel: f64, abs: f64) -> bool {
    (got - want).abs() <= rel * want.abs() + abs
}

fn run(d: &Data, tolerance: f64, max_iterations: usize) -> Solution {
    solve(&problem(d), &Options { tolerance, max_iterations, ..Options::default() }, &|| false).unwrap()
}

/// the upper triangle of a dense block by columns, a diagonal block as it is
fn flat(shape: &[(usize, bool)], x: &[Vec<f64>]) -> Vec<f64> {
    shape.iter().zip(x).flat_map(|(&(n, diag), x)| if diag { x.clone() } else { (0..n).flat_map(|j| (0..=j).map(move |i| i + j * n)).map(|k| x[k]).collect() }).collect()
}

#[test]
fn iterates_and_measures() {
    // the problems of check/fixed.py
    let mixed = data(&[(3, false), (2, true)], &[1.0, 2.0], &[(0, 0, 0, 0, 2.0), (0, 0, 0, 1, -1.0), (0, 0, 1, 1, 1.0), (0, 0, 1, 2, 3.0), (0, 1, 0, 0, 1.0), (0, 1, 1, 1, -2.0),
        (1, 0, 0, 0, 1.0), (1, 0, 1, 1, 2.0), (1, 0, 0, 2, 0.5), (1, 0, 2, 2, 1.0), (1, 1, 1, 1, 3.0), (2, 0, 0, 1, 1.0), (2, 0, 2, 2, 4.0), (2, 1, 0, 0, 1.0), (2, 1, 1, 1, 1.0)]);
    let cone = data(&[(2, false), (1, true)], &[0.0], &[(0, 0, 0, 0, 1.0), (0, 0, 0, 1, 2.0), (0, 1, 0, 0, 1.0), (1, 0, 0, 0, 1.0), (1, 0, 1, 1, -1.0), (1, 0, 0, 1, 1.0), (1, 1, 0, 0, 0.5)]);
    let mut w: Vec<Item> = Vec::new();
    for i in 0..5 {
        w.extend([(0, 0, i, i, -1.0 - i as f64), (1, 0, i, i, 1.0)]);
    }
    for i in 0..6 {
        w.extend([(0, 1, i, i, i as f64 - 2.0), (1, 1, i, i, 0.25 * i as f64)]);
    }
    w.extend([(2, 0, 0, 4, 1.0), (2, 0, 1, 3, 2.0), (2, 1, 5, 5, 0.125)]);
    let wide = data(&[(5, false), (6, true)], &[3.0, -1.0], &w);
    for (name, d, rows) in [("mixed", &mixed, fixed_values::MIXED), ("cone", &cone, fixed_values::CONE), ("wide", &wide, fixed_values::WIDE)] {
        for &(k, x, y, s, m) in rows {
            let q = run(d, 1e-8, k);
            assert_eq!((q.status, q.iterations), (Status::IterationLimit, k), "{name}");
            let e = &q.measures;
            let got = [q.primal_objective, q.dual_objective, e.dimacs[0], e.dimacs[2], e.dimacs[4], e.dimacs[5], e.primal_residual, e.dual_residual, e.primal_size, e.dual_size];
            for (what, got, want) in [("x", &flat(&d.shape, &q.x)[..], x), ("y", &q.y, y), ("s", &flat(&d.shape, &q.s), s), ("measures", &got, &m)] {
                assert_eq!(got.len(), want.len());
                let size = want.iter().fold(0.0f64, |m, v| m.max(v.abs()));
                for (i, (g, w)) in got.iter().zip(want).enumerate() {
                    assert!(near(*g, *w, 1e-9, 1e-11 * size), "{name} after {k}, {what}[{i}]: {g:e} {w:e}");
                }
            }
            assert_eq!([e.dimacs[1], e.dimacs[3]], [0.0, 0.0]);
            assert!(q.certificate.is_none());
        }
    }
}

/// least eigenvalue 1 of [[2, 1], [1, 2]], scaled by c and with trace X = t: X = t/2 [[1, -1], [-1, 1]], y = c,
/// S = c [[1, 1], [1, 1]], value c t
fn eigenvalue(c: f64, t: f64) -> Data {
    data(&[(2, false)], &[t], &[(0, 0, 0, 0, 2.0 * c), (0, 0, 0, 1, c), (0, 0, 1, 1, 2.0 * c), (1, 0, 0, 0, 1.0), (1, 0, 1, 1, 1.0)])
}

#[test]
fn a_solution_field_by_field() {
    let d = eigenvalue(3.0, 5.0);
    let q = run(&d, 1e-8, 200);
    claim(&d, &q).unwrap();
    assert_eq!(q.status, Status::Optimal);
    for (got, want) in [(&q.x[0], [2.5, -2.5, -2.5, 2.5]), (&q.s[0], [3.0; 4])] {
        assert!(got.iter().zip(want).all(|(g, w)| near(*g, w, 2e-7, 0.0)), "{got:?}");
    }
    assert!(near(q.y[0], 3.0, 3e-8, 0.0) && near(q.primal_objective, 15.0, 3e-8, 0.0) && near(q.dual_objective, 15.0, 3e-8, 0.0));
    // |X| = 5, beta = |b| / |A| = 5 / sqrt 2; |S| = 6, gamma = |C| = 3 sqrt 10
    assert!(near(q.measures.primal_size, 2f64.sqrt(), 1e-7, 0.0) && near(q.measures.dual_size, 2.0 / 10f64.sqrt(), 1e-7, 0.0));
    assert!(q.primal_interior && q.certificate.is_none());
    assert!(q.dual_interior.as_ref().is_some_and(|y| y[0] < 3.0));
    // the tolerance stops the iteration earlier or later
    let [rough, usual, fine] = [1e-2, 1e-8, 1e-11].map(|t| run(&d, t, 200));
    assert_eq!([rough.status, usual.status, fine.status], [Status::Optimal; 3]);
    assert!(rough.iterations < usual.iterations && usual.iterations < fine.iterations);
    assert!((rough.primal_objective - 15.0).abs() > 1e-6 && (fine.primal_objective - 15.0).abs() < 1e-9);
    // on small problems without the engine's kernel the count of iterations is reproducible
    assert_eq!([rough.iterations, usual.iterations, fine.iterations], [4, 7, 9]);
}

#[test]
fn conditions_for_optimal() {
    // X11 = 0 leaves no interior point on the X side; the value 1 = min X22, X22 = 1 is right
    let q = solved(&data(&[(2, false)], &[0.0, 1.0], &[(0, 0, 1, 1, 1.0), (0, 0, 0, 0, 1.0), (1, 0, 0, 0, 1.0), (2, 0, 1, 1, 1.0)]));
    assert_eq!((q.status, q.primal_interior, q.dual_interior.is_some()), (Status::IllPosed, false, true));
    assert!(near(q.primal_objective, 1.0, 1e-7, 0.0));
    // minimise 0 x1 + x2, x2 - x1 = 0 ... S = (y, 1 - y); and with C = (1, -1): S = (1 + y, -1 - y) has no interior
    let q = solved(&data(&[(2, true)], &[0.0], &[(0, 0, 0, 0, 1.0), (0, 0, 1, 1, -1.0), (1, 0, 0, 0, -1.0), (1, 0, 1, 1, 1.0)]));
    assert!(q.status != Status::Optimal && q.dual_interior.is_none() && q.primal_interior, "{:?}", q.status);
}

#[test]
fn certificates() {
    // 2 (X11 - 1e-9 X22) = -4: b'y = 1 gives y = -1/4. beta = |b| / |A| = 2, and with 0.9 tol, then a tenth of it, the scaled
    // shortfall that is tried must be above 1e-9: 0.9e-8, 0.9e-8, 1.8e-9; the result is 1.01 times that over beta
    let d = |c: f64| data(&[(2, false)], &[-4.0], &[(0, 0, 0, 0, c), (1, 0, 0, 0, 2.0), (1, 0, 1, 1, -2e-9)]);
    for (tolerance, want) in [(1e-8, 0.9e-8), (1e-7, 0.9e-8), (2e-9, 1.8e-9)] {
        let q = run(&d(0.0), tolerance, 200);
        claim_at(&d(0.0), &q, tolerance).unwrap();
        assert_eq!(q.status, Status::PrimalInfeasible);
        let Some(Certificate::Primal { y, shortfall, proved }) = q.certificate else { panic!() };
        assert!(near(y[0], -0.25, 1e-15, 0.0) && near(shortfall, want * 1.01 / 2.0, 1e-6, 0.0) && !proved, "{y:?} {shortfall:e}");
        assert!(!q.primal_interior && q.dual_interior.is_none());
    }
    // below 1e-9 there is no such certificate, and X = (2e-9 X22 - 4) / 2 exists
    assert_ne!(run(&d(0.0), 5e-10, 200).status, Status::PrimalInfeasible);
    // with + 1e-9 instead it is proved: shortfall 0
    let q = solved(&data(&[(2, false)], &[-4.0], &[(1, 0, 0, 0, 2.0), (1, 0, 1, 1, 2e-9)]));
    assert_eq!(q.certificate, Some(Certificate::Primal { y: vec![-0.25], shortfall: 0.0, proved: true }));
    // min -5 X11, X22 + t X11 = 0: <C, X> = -1 gives X11 = 1/5, <A, X> >= t / 5; in scaled units t
    let d = |t: f64| data(&[(2, false)], &[0.0], &[(0, 0, 0, 0, -5.0), (1, 0, 1, 1, 1.0), (1, 0, 0, 0, t)]);
    let q = solved(&d(1e-9));
    assert_eq!(q.status, Status::DualInfeasible);
    let Some(Certificate::Dual { x, shortfall }) = &q.certificate else { panic!() };
    assert!(near(x[0][0], 0.2, 1e-14, 0.0) && x[0][3] > 0.0 && *shortfall >= 2e-10 && *shortfall <= 2e-9, "{x:?} {shortfall:e}");
    assert!(near(*shortfall, x[0][3] + 1e-9 * x[0][0], 1e-6, 3e-16), "{shortfall:e}");
    // t = 1e-7 is above the tolerance 1e-8 and below 1e-6
    assert_ne!(run(&d(1e-7), 1e-8, 200).status, Status::DualInfeasible);
    assert_eq!(run(&d(1e-7), 1e-6, 200).status, Status::DualInfeasible);
}

#[test]
fn dependent_constraints_and_memory() {
    // A2 = (1, t) against A1 = (1, 0), and with off-diagonal elements: the distance is t / sqrt(1 + t^2)
    let go = |items: &[Item], shape: &[(usize, bool)]| solve(&problem(&data(shape, &[1.0, 1.0], items)), &Options::default(), &|| false).map(|s| s.status);
    for t in [1e-10, 3e-10, 9e-10] {
        let r = go(&[(1, 0, 0, 0, 2.0), (2, 0, 0, 0, 1.0), (2, 0, 1, 1, t)], &[(2, true)]);
        assert!(matches!(r, Err(Error::Dependent { index: 2, distance }) if near(distance, t, 1e-5, 0.0)), "{r:?}");
        // [[1, 1], [1, 0]] has the norm sqrt 3, and an element t beside it
        let r = go(&[(1, 0, 0, 0, 2.0), (1, 0, 0, 1, 2.0), (2, 0, 0, 0, 1.0), (2, 0, 0, 1, 1.0), (2, 0, 1, 1, t)], &[(2, false)]);
        assert!(matches!(r, Err(Error::Dependent { index: 2, distance }) if near(distance, t / 3f64.sqrt(), 1e-5, 0.0)), "{r:?}");
    }
    assert!(go(&[(1, 0, 0, 0, 2.0), (2, 0, 0, 0, 1.0), (2, 0, 1, 1, 1e-7)], &[(2, true)]).is_ok());
    // 8 (2 m^2 + 18 sum n^2 + 6 max n^2) + 200 nnz + 1024 K + 2^24 with m = 2, blocks Dense(3), Diag(4), Dense(2), 5 elements
    let d = data(&[(3, false), (4, true), (2, false)], &[1.0, 1.0], &[(0, 1, 3, 3, 1.0), (1, 0, 0, 0, 1.0), (1, 0, 0, 1, 1.0), (2, 2, 1, 1, 1.0), (2, 1, 0, 0, 1.0)]);
    let needed = 8 * (2 * 4 + 18 * (9 + 4 + 4) + 6 * 9) + 200 * 5 + 1024 * 3 + (1 << 24);
    let r = |memory_cap| solve(&problem(&d), &Options { memory_cap, max_iterations: 0, ..Options::default() }, &|| false).map(|s| s.status);
    assert_eq!(r(needed - 1), Err(Error::Memory { needed, cap: needed - 1 }));
    assert_eq!(r(needed), Ok(Status::IterationLimit));
    assert_eq!((MAX_BLOCK, MAX_ABS, MIN_ABS), (65_536, 1e100, 1e-100));
    let o = Options::default();
    assert_eq!((o.tolerance, o.max_iterations, o.memory_cap), (1e-8, usize::MAX, u64::MAX));
    let e = [Entry { mat: 1, block: 0, row: 0, col: 0, value: 1.0 }];
    for (n, cap) in [(65_537, u64::MAX), (2, 0)] {
        let p = Problem::new(&[Block::Dense(n)], &[1.0], &e).unwrap();
        assert!(matches!(solve(&p, &Options { memory_cap: cap, ..o.clone() }, &|| false), Err(Error::Memory { .. })));
    }
    // the ends of the ranges
    for (value, ok) in [(1e100, true), (1.0001e100, false), (-1e100, true), (1e-100, true), (0.9999e-100, false)] {
        assert_eq!(Problem::new(&[Block::Diag(1)], &[value], &e).is_ok(), ok);
        assert_eq!(Problem::new(&[Block::Diag(1)], &[1.0], &[Entry { value, ..e[0] }]).is_ok(), ok);
    }
    for (tolerance, ok) in [(1e-12, true), (0.99e-12, false), (1e-2, true), (1.01e-2, false)] {
        assert_eq!(solve(&problem(&d), &Options { tolerance, max_iterations: 0, ..o.clone() }, &|| false).is_ok(), ok);
    }
}

#[test]
fn rigorous_bounds() {
    // C = [[2, 1], [1, 2]] + diag(1, 4), A = I + diag(1, 2), b = 3. y = 1.5: C - 1.5 A = [[.5, 1], [1, .5]] (least eigenvalue
    // -1/2), diag(-1/2, 1). Bound 4.5 - t1/2 - t2/2
    let two = data(&[(2, false), (2, true)], &[3.0], &[(0, 0, 0, 0, 2.0), (0, 0, 0, 1, 1.0), (0, 0, 1, 1, 2.0), (0, 1, 0, 0, 1.0), (0, 1, 1, 1, 4.0),
        (1, 0, 0, 0, 1.0), (1, 0, 1, 1, 1.0), (1, 1, 0, 0, 1.0), (1, 1, 1, 1, 2.0)]);
    let p = problem(&two);
    let bound = |y: f64, t: [f64; 2]| lower_bound(&p, &[y], &t, &|| false).unwrap();
    for (t, want) in [([0.0, 0.0], 4.5), ([2.0, 0.0], 3.5), ([0.0, 3.0], 3.0), ([2.0, 3.0], 2.0)] {
        let b = bound(1.5, t);
        assert!(b.bound <= want && b.bound > want - 4e-9, "{t:?} {}", b.bound);
        let d = &b.least_eigenvalues;
        assert!(d.len() == 2 && d[0] <= -0.5 && d[0] > -0.5 - 2e-9 && d[1] <= -0.5 && d[1] > -0.5 - 1e-15, "{d:?}");
    }
    // y = 0.5: both blocks positive definite (least eigenvalues 1/2): b'y alone, also with infinite traces
    let b = bound(0.5, [f64::INFINITY; 2]);
    assert!(b.bound <= 1.5 && b.bound > 1.5 - 1e-15 && b.least_eigenvalues.iter().all(|d| *d > 0.0 && *d <= 0.5), "{b:?}");
    // a row of zeros: the eigenvalue 0, exactly, and so no interior point
    let q = problem(&data(&[(3, false)], &[1.0], &[(0, 0, 0, 0, 1.0), (0, 0, 2, 2, 5.0), (1, 0, 0, 0, 1.0)]));
    let b = lower_bound(&q, &[0.5], &[7.0], &|| false).unwrap();
    assert!(b.least_eigenvalues == [0.0] && b.bound < 0.5 && b.bound > 0.5 - 2e-16, "{b:?}");
    // from the interior point -10: 1.5 - 11.5 t is feasible for t >= 1/23; the first of 1e-14 6^k above that is 6^17
    let (v, z) = lower_bound_from_interior(&p, &[1.5], &[-10.0], &|| false).unwrap();
    let want = 1.5 - 11.5 * 1e-14 * 6f64.powi(17);
    assert!(near(z[0], want, 1e-13, 0.0) && near(v, 3.0 * want, 1e-13, 0.0) && v <= 3.0 * z[0], "{v} {z:?}");
    // y itself when it is feasible; the inner point when nothing before it is; no bound without one
    assert_eq!(lower_bound_from_interior(&p, &[0.5], &[-10.0], &|| false).unwrap().1, [0.5]);
    assert_eq!(lower_bound_from_interior(&p, &[1.5], &[0.96875], &|| false).unwrap().1, [0.96875]);
    assert_eq!(lower_bound_from_interior(&p, &[1.5], &[1.25], &|| false).unwrap(), (f64::NEG_INFINITY, vec![1.25]));
    // infeasible: -A psd needs y < 0, b'y > 0 a negative b
    let q = |b: f64, a22: f64| problem(&data(&[(2, false)], &[b], &[(1, 0, 0, 0, 1.0), (1, 0, 0, 1, 0.5), (1, 0, 1, 1, a22)]));
    let proved = |b: f64, a22: f64, y: f64| prove_primal_infeasible(&q(b, a22), &[y], &|| false).unwrap();
    // [[1, .5], [.5, a]] is psd from a = 1/4 on
    assert!(proved(-1.0, 0.2500001, -1.0) && !proved(-1.0, 0.2499999, -1.0) && !proved(1.0, 0.2500001, -1.0) && !proved(-1.0, 0.2500001, 1.0));
    assert_eq!(prove_primal_infeasible(&q(-1.0, 1.0), &[], &|| false), Err(Error::BadArgument("y must have one finite number per constraint")));
}

#[test]
fn eigenvalue_bounds() {
    // [[4, 1, 0], [1, 4, 2], [0, 2, 4]]: 4 - sqrt 5, 4, 4 + sqrt 5; with the diagonal shifted, and scaled by 1e-170 and 1e170
    for shift in [0.0, -4.0, 6.0] {
        for scale in [1.0, 1e-170, 1e170] {
            let d = (4.0 + shift) * scale;
            // the lower triangle is not read
            let a = [d, 9e200, f64::NAN, scale, d, 7.0, 0.0, 2.0 * scale, d];
            let want = (4.0 + shift - 5f64.sqrt()) * scale;
            let got = least_eigenvalue_bound(&a, 3, &|| false).unwrap();
            assert!(got <= want + 1e-15 * scale && got > want - 1e-8 * scale, "{shift} {scale:e}: {got:e} {want:e}");
        }
    }
}

#[test]
fn reader_and_problem() {
    let text = "* c\n2 = m\n3\n{2, -3, 1}\n1.5, -2\n0 1 1 2 3.0\n1 1 2 2 -4\n1 2 3 3 5e-1\n2 3 1 1 7\n2 1 1 1 0\n";
    let p = read_sdpa(text).unwrap();
    assert_eq!((p.constraints(), p.rhs()), (2, &[1.5, -2.0][..]));
    assert_eq!(p.blocks(), [Block::Dense(2), Block::Diag(3), Block::Diag(1)]);
    assert_eq!(p.blocks().iter().map(|b| b.size()).collect::<Vec<_>>(), [2, 3, 1]);
    let e = |mat, block, row, col, value| Entry { mat, block, row, col, value };
    // C = -F0; zeros are dropped; the upper triangle, sorted
    let want = [e(0, 0, 0, 1, -3.0), e(1, 0, 1, 1, -4.0), e(1, 1, 2, 2, 0.5), e(2, 2, 0, 0, 7.0)];
    assert_eq!(p.entries().collect::<Vec<_>>(), want);
    let q = Problem::new(p.blocks(), p.rhs(), &[want[3], want[1], e(0, 0, 1, 0, -3.0), want[2], want[0]]).unwrap();
    assert_eq!(q.entries().collect::<Vec<_>>(), want);
}

#[test]
fn error_texts() {
    for (e, text) in [
        (Error::Empty, "no block, no constraint, or a block of size 0"),
        (Error::BadIndex { entry: 3 }, "entry 3: no such matrix, block, row or column"),
        (Error::NotFinite { mat: 2 }, "NaN or infinity in the data of matrix 2"),
        (Error::OutOfRange { mat: 2 }, "a nonzero outside 1e-100..1e100 in the data of matrix 2"),
        (Error::Unsymmetric { mat: 1, block: 2, row: 3, col: 4 }, "matrix 1 is not symmetric (block 2, row 3, column 4)"),
        (Error::Duplicate { mat: 1, block: 2, row: 3, col: 4 }, "matrix 1: element given twice (block 2, row 3, column 4)"),
        (Error::Dependent { index: 5, distance: 2e-10 }, "constraint 5 depends linearly on those before it (relative distance 2.0e-10)"),
        (Error::Memory { needed: 7, cap: 6 }, "needs about 7 bytes, the cap is 6"),
        (Error::Memory { needed: 6, cap: 6 }, "a dense block is larger than 65536"),
        (Error::OutOfMemory, "out of memory"),
        (Error::BadArgument("x"), "x"),
        (Error::Syntax { line: 9 }, "line 9 can't be read"),
        (Error::Cancelled, "cancelled"),
        (Error::Internal, "internal error"),
    ] {
        assert_eq!(e.to_string(), text);
    }
}
