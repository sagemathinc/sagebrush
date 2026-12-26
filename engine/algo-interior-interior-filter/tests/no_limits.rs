//! What has no limit of the pack's own: the size of the returned Hessian, the pairs of limited memory, the entries of a
//! pattern. `max_factor` is the caller's.
use nlp_interior_filter::ldl::{LdlError, Symbolic};
use nlp_interior_filter::*;

/// min sum (x_i - i)^2 / 2 in units w_i: the matrix is returned for more than 2000 variables, unless it isn't wanted.
#[test]
fn the_hessian_of_many_variables() {
    let n = 2100;
    let run = |full_hess: bool| {
        let mut p: Problem<()> = Problem::free(n, Box::new(|x| Ok(x.iter().map(|v| 1.5 * (v - 1.0) * (v - 1.0)).sum()))).grad(Box::new(|x, g| {
            g.iter_mut().zip(x).for_each(|(g, v)| *g = 3.0 * (v - 1.0));
            Ok(())
        }));
        solve(&mut p, &vec![0.0; n], &Options { full_hess, ..Options::default() }, &mut NoHooks).unwrap()
    };
    let s = run(true);
    assert_eq!((s.status, s.hess.len()), (Status::Converged, n * n));
    assert!((0..n).all(|i| (s.hess[i * n + i] - 3.0).abs() < 1e-9) && s.hess[1].abs() < 1e-9);
    assert_eq!((run(false).status, run(false).hess.len()), (Status::Converged, 0));
}

/// More than 50 pairs are kept: on a quadratic of 60 variables they give another run than 50 do.
#[test]
fn as_many_pairs_as_asked_for() {
    let n = 80;
    let run = |k: usize| {
        let mut p: Problem<()> = Problem::free(n, Box::new(|x| Ok(x.iter().enumerate().map(|(i, v)| (1.0 + i as f64).powi(2) * (v - 1.0).powi(2) + 0.01 * v.powi(4)).sum())));
        let s = solve(&mut p, &vec![0.0; n], &Options { hessian: HessianMode::LimitedBfgs(k), ..Options::default() }, &mut NoHooks).unwrap();
        assert_eq!(s.status, Status::Converged);
        (s.counts.iterations, s.hess)
    };
    let (few, many) = (run(50), run(70));
    assert!(few.0 > 50 && few != many, "{} {}", few.0, many.0);
}

/// The ordering of a large matrix asks whether to stop.
#[test]
fn the_ordering_can_be_cancelled() {
    let k = 300;
    let (mut r, mut c) = (vec![], vec![]);
    for i in 0..k * k {
        for j in [i, i + 1, i + k] {
            if j < k * k && !(j == i + 1 && j % k == 0) {
                r.push(j);
                c.push(i);
            }
        }
    }
    let mut asked = 0;
    let e = Symbolic::with_cancel(k * k, &r, &c, &vec![false; k * k], 0, usize::MAX, &mut || {
        asked += 1;
        asked == 3
    });
    assert_eq!((e.err(), asked), (Some(LdlError::Cancelled), 3));
}
