//! Its own process, since the request to stop is global.
mod common;
use bvp_collocation::*;
use common::{linspace, Rng};
use std::cell::Cell;

#[test]
fn cancelling() {
    // stop at a random call of f; the request is seen at the next check and unwinds
    let guess = Guess::constant(linspace(0.0, 1.5, 5), &[1.0, 0.0], vec![]).unwrap();
    let mut r = Rng(5);
    for _ in 0..5 {
        let (calls, stop) = (Cell::new(0usize), 1 + r.below(20));
        let mut c: FnProblem<'_, ()> = FnProblem::new(
            |_, y, _, _, f| {
                calls.set(calls.get() + 1);
                if calls.get() == stop {
                    sagebrush_interrupt::request();
                }
                f[0] = y[1];
                f[1] = -y[0];
                Ok(())
            },
            |a, b, _, g| { g[0] = a[0]; g[1] = b[0] - 2.0; Ok(()) },
        );
        let out = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| solve(&mut c, &guess, &Options { rtol: 1e-9, max_nodes: 10_000, ..Options::solve_bvp() }).map(|_| ())));
        sagebrush_interrupt::clear();
        assert!(out.unwrap_err().is::<sagebrush_interrupt::Interrupted>());
    }
}
