//! Every long pass over the mesh checks for a request to stop. Its own process: the counter is global.
use bvp_collocation::*;
use sagebrush_interrupt::hooks;

#[test]
fn every_pass_checks() {
    // y' = -y, y(0) = 1 with its exact derivative: one Newton step on one mesh of 4096 intervals
    let mut c = FnProblem::<()>::new(|_, y, _, _, f| { f[0] = -y[0]; Ok(()) }, |a, _, _, g| { g[0] = a[0] - 1.0; Ok(()) })
        .with_rhs_jac(|_, _, _, _, d, _| { d[0] = -1.0; Ok(()) });
    let guess = Guess::constant((0..4097).map(|i| i as f64 / 4096.0).collect(), &[1.0], vec![]).unwrap();
    hooks::reset();
    let s = solve(&mut c, &guess, &Options { max_nodes: 5000, ..Options::solve_bvp() }).unwrap();
    let k = s.counters;
    assert!(s.converged() && k.meshes == 1 && k.factorizations == 1 && k.solves == 2, "{k:?}");
    // 4095 eliminated nodes: every 32 in the factorization, every 1024 on the way there and back in each solution
    let (factor, solutions) = (128, 2 * (4 + 4));
    // every 1024 intervals in the residual; every 1024 points in f: twice nodes and midpoints, once two samples each
    let (residual, f) = (4, 2 * (5 + 4) + 8);
    assert_eq!(hooks::total(), 1 + factor + solutions + residual + f);
}
