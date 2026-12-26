//! What the reviews of the sixth round (d2fe6e8d503523df) found: the first test fails there, the second holds a line that
//! no other test noticed.
use nlp_interior_filter::*;

const INF: f64 = f64::INFINITY;

/// The returned matrix with limited memory is the one the stored pairs define, also where one update cancels nearly all of
/// the matrix before it. `want`: the stored pairs of the run put into the update formula in 150 digits.
#[test]
fn a_limited_memory_matrix_is_right() {
    type G = fn(&[f64]) -> (f64, [f64; 2]);
    let plus: G = |x| (x[0] * x[0] + x[1] * x[1] - 10.0, [2.0 * x[0], 2.0 * x[1]]);
    let minus: G = |x| (10.0 - x[0] * x[0] - x[1] * x[1], [-2.0 * x[0], -2.0 * x[1]]);
    let near = |x: &[f64], a: f64, b: f64| ((x[0] - a).powi(2) + (x[1] - b).powi(2), [2.0 * (x[0] - a), 2.0 * (x[1] - b)]);
    type Case = (&'static str, Box<dyn Fn(&[f64]) -> (f64, [f64; 2])>, bool, f64, [f64; 2], usize, [f64; 3]);
    let cases: [Case; 3] = [
        ("nearest to (-3, -2)", Box::new(move |x| near(x, -3.0, -2.0)), true, -INF, [1.0, 1.0], 3, [1.136956776, 0.6136552862, 0.5083313851]),
        ("2x^2 - 2xy + y^2", Box::new(|x| (2.0 * x[0] * x[0] - 2.0 * x[0] * x[1] + x[1] * x[1], [4.0 * x[0] - 2.0 * x[1], 2.0 * x[1] - 2.0 * x[0]])), true, 0.0, [0.0, 0.0], 10, [3.272737268, -1.975594545, 1.205251979]),
        ("nearest to (0, -2)", Box::new(move |x| near(x, 0.0, -2.0)), false, -INF, [-1.0, 2.0], 5, [0.437564845, -0.004168179473, 0.3644223602]),
    ];
    for (name, f, sign, lb, x0, pairs, want) in cases {
        let f = std::rc::Rc::new(f);
        let g = f.clone();
        let mut p: Fmincon<()> = Fmincon::new(Box::new(move |x| Ok(f(x).0)));
        p.grad = Some(Box::new(move |x, o| { o.copy_from_slice(&g(x).1); Ok(()) }));
        (p.lb, p.ub, p.max_iterations) = (vec![lb; 2], vec![INF; 2], 300);
        p.hessian = HessianMode::LimitedBfgs(pairs);
        let circle = if sign { plus } else { minus };
        p.nonlcon = Some(Nonlcon {
            nc: 0,
            nceq: 1,
            f: Box::new(move |x, _, e| { e[0] = circle(x).0; Ok(()) }),
            grad: Some(Box::new(move |x, _, e| { e.copy_from_slice(&circle(x).1); Ok(()) })),
        });
        let r = fmincon(p, &x0, &mut NoHooks).unwrap();
        println!("{name}: flag {} x {:?} hessian {:?}", r.exitflag, r.x, r.hessian);
        let h = &r.hessian;
        let size = want[0].max(want[2]);
        assert_eq!(r.exitflag, 1, "{name}");
        assert_eq!(h[1], h[2], "{name}");
        for (h, w) in [h[0], h[1], h[3]].iter().zip(want) {
            assert!((h - w).abs() < 1e-6 * size, "{name}: {h} for {w}");
        }
    }
}

/// A variable without bound is noticed on either side, also with no limit for f.
#[test]
fn a_variable_diverges_to_either_side() {
    for sign in [1.0, -1.0] {
        let mut p: Problem<()> = Problem::new(vec![-INF; 2], vec![INF; 2], Box::new(move |x| Ok(-sign * x[0] + (x[1] - 1.0).powi(2))));
        p = p.grad(Box::new(move |x, g| { (g[0], g[1]) = (-sign, 2.0 * (x[1] - 1.0)); Ok(()) }));
        let o = Options { objective_limit: -INF, ..Options::default() };
        let r = solve(&mut p, &[0.0, 0.0], &o, &mut NoHooks).unwrap();
        assert!(r.status == Status::Diverging && sign * r.x[0] > 1e20, "{sign}: {:?} {:?}", r.status, r.x);
    }
}
