//! MATLAB's form and signs, against KKT conditions written in MATLAB's convention, and SciPy's signs.
mod common;
use common::*;
use nlp_interior_filter::*;

#[test]
fn signs_and_flags() {
    // min (x-3)^2 + (y+2)^2 + (z-1)^2 + w^2, x + y <= 1 (active), x - z = 0.5, -1 <= y (active), w^2 - x <= 9 (not), w + z = 2
    for level in 0..3 {
        let f = |x: &[f64]| (x[0] - 3.0).powi(2) + (x[1] + 2.0).powi(2) + (x[2] - 1.0).powi(2) + x[3] * x[3];
        let mut p: Fmincon<()> = Fmincon::new(Box::new(move |x| Ok(f(x))));
        // by columns
        p.a = Linear::by_columns(&[1.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 1.0], &[1.0, 50.0]);
        p.aeq = Linear::by_rows(&[1.0, 0.0, -1.0, 0.0], 4, &[0.5]);
        p.lb = vec![-INF, -1.0, -INF, -INF];
        p.nonlcon = Some(Nonlcon {
            nc: 1,
            nceq: 1,
            f: Box::new(|x, c, ceq| { c[0] = x[3] * x[3] - x[0] - 9.0; ceq[0] = x[3] + x[2] - 2.0; Ok(()) }),
            grad: if level > 0 { Some(Box::new(|x, c, ceq| { c.copy_from_slice(&[-1.0, 0.0, 0.0, 2.0 * x[3]]); ceq.copy_from_slice(&[0.0, 0.0, 1.0, 1.0]); Ok(()) })) } else { None },
        });
        if level > 0 {
            p.grad = Some(Box::new(|x, g| { g.copy_from_slice(&[2.0 * (x[0] - 3.0), 2.0 * (x[1] + 2.0), 2.0 * (x[2] - 1.0), 2.0 * x[3]]); Ok(()) }));
        }
        if level > 1 {
            p.hess = Some(Box::new(|_, l, e, h| { assert!(l.len() == 1 && e.len() == 1); h.fill(0.0); for i in 0..4 { h[i * 5] = 2.0; } h[15] += 2.0 * l[0]; Ok(()) }));
        }
        let r = fmincon(p, &[0.0; 4], &mut NoHooks).unwrap();
        println!("{r:?}");
        let (x, l) = (&r.x, &r.lambda);
        assert_eq!(r.exitflag, 1);
        assert!((x[0] - 2.0).abs() < 1e-5 && (x[1] + 1.0).abs() < 1e-5 && (x[2] - 1.5).abs() < 1e-5 && (x[3] - 0.5).abs() < 1e-5);
        // grad f + A'l + Aeq'l + Jc'l + Jceq'l - lower + upper = 0
        let g = [2.0 * (x[0] - 3.0), 2.0 * (x[1] + 2.0), 2.0 * (x[2] - 1.0), 2.0 * x[3]];
        let r0 = [
            g[0] + l.ineqlin[0] + l.eqlin[0] - l.ineqnonlin[0],
            g[1] + l.ineqlin[0] - l.lower[1] + l.upper[1],
            g[2] - l.eqlin[0] + l.eqnonlin[0],
            g[3] + l.ineqlin[1] + 2.0 * x[3] * l.ineqnonlin[0] + l.eqnonlin[0],
        ];
        assert!(r0.iter().all(|r| r.abs() < 1e-5), "{r0:?}");
        assert!(l.ineqlin[0] > 0.1 && l.lower[1] > 0.1 && l.ineqlin[1] < 1e-5 && l.ineqnonlin[0] < 1e-5 && l.upper == vec![0.0; 4]);
        for (a, b) in r.grad.iter().zip(&g) {
            assert!((a - b).abs() < 1e-6);
        }
        assert!(r.hessian.len() == 16 && r.output.func_count > 0 && r.output.bestfeasible.is_some());
    }
}

#[test]
fn hessian_function_in_restoration() {
    // infeasible: the restoration asks for the constraints' part alone, taken as a difference
    let mut p: Fmincon<()> = Fmincon::new(Box::new(|x| Ok(x[0].powi(4))));
    p.grad = Some(Box::new(|x, g| { g[0] = 4.0 * x[0].powi(3); Ok(()) }));
    p.nonlcon = Some(Nonlcon { nc: 1, nceq: 0, f: Box::new(|x, c, _| { c[0] = x[0] * x[0] + 1.0; Ok(()) }), grad: Some(Box::new(|x, c, _| { c[0] = 2.0 * x[0]; Ok(()) })) });
    p.hess = Some(Box::new(|x, l, _, h| { h[0] = 12.0 * x[0] * x[0] + 2.0 * l[0]; Ok(()) }));
    let r = fmincon(p, &[2.0], &mut NoHooks).unwrap();
    assert!(r.exitflag == -2 && r.output.status == Status::LocallyInfeasible && r.x[0].abs() < 1e-4, "{r:?}");
}

#[test]
fn other_flags() {
    let make = || Fmincon::<()>::new(Box::new(|x| Ok(100.0 * (x[1] - x[0] * x[0]).powi(2) + (1.0 - x[0]).powi(2))));
    let r = fmincon(make(), &[-1.2, 1.0], &mut NoHooks).unwrap();
    assert!(r.exitflag == 1 && (r.x[0] - 1.0).abs() < 1e-4);
    assert_eq!(fmincon(Fmincon { max_iterations: 3, ..make() }, &[-1.2, 1.0], &mut NoHooks).unwrap().exitflag, 0);
    assert_eq!(fmincon(Fmincon { max_function_evaluations: 9, ..make() }, &[-1.2, 1.0], &mut NoHooks).unwrap().exitflag, 0);
    let mut h = WithHooks { cancel: || false, iterate: |_: &IterInfo| true };
    assert_eq!(fmincon(make(), &[-1.2, 1.0], &mut h).unwrap().exitflag, -1);
    let r = fmincon(Fmincon::<()>::new(Box::new(|x| Ok(-x[0]))), &[0.0], &mut NoHooks).unwrap();
    assert_eq!(r.exitflag, -3);
    assert!(matches!(fmincon(Fmincon { lb: vec![1.0; 2], ub: vec![0.0; 2], ..make() }, &[0.0; 2], &mut NoHooks), Err(Error::BadInput(_))));
    assert!(matches!(fmincon(Fmincon { a: Linear::by_rows(&[1.0, 1.0], 2, &[f64::NAN]), ..make() }, &[0.0; 2], &mut NoHooks), Err(Error::BadInput(_))));
    // b = Inf is no constraint
    assert_eq!(fmincon(Fmincon { a: Linear::by_rows(&[1.0, 1.0], 2, &[INF]), ..make() }, &[0.0; 2], &mut NoHooks).unwrap().exitflag, 1);
}

#[test]
fn scipy_signs() {
    // min x^2 with 1 <= x <= 5 as a constraint: SciPy's v is negative at a lower side
    let mut p: Problem<()> = Problem::free(1, Box::new(|x| Ok(x[0] * x[0]))).constraints(vec![1.0], vec![5.0], Box::new(|x, c| { c[0] = x[0]; Ok(()) }));
    let s = solve(&mut p, &[3.0], &Options::default(), &mut NoHooks).unwrap();
    let (v, _) = trust_constr_multipliers(&s.y, &s.z);
    assert!((v[0] + 2.0).abs() < 1e-6 && (s.grad[0] + v[0]).abs() < 1e-7);
}

#[test]
fn constr_optim_form() {
    // ui x - ci >= 0 with Rosenbrock's function: the solution has x1 - x2 = 0.1 or x1 = 0.9 active
    let mut p: Fmincon<()> = Fmincon::new(Box::new(|x| Ok(100.0 * (x[1] - x[0] * x[0]).powi(2) + (1.0 - x[0]).powi(2))));
    p.a = Linear::from_constr_optim(&[-1.0, 1.0, 0.0, -1.0], &[-0.9, 0.1]);
    p.optimality_tolerance = 1e-9;
    let r = fmincon(p, &[0.5, 0.0], &mut NoHooks).unwrap();
    println!("constrOptim's problem: f {:.10} x {:?} f calls {}", r.fval, r.x, r.output.func_count);
    assert!(r.exitflag == 1 && -r.x[0] >= -0.9 - 1e-7 && r.x[0] - r.x[1] >= 0.1 - 1e-7);
}
