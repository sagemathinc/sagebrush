//! `Options::room` and stops within the passes over all the data.
mod common;
use common::*;
use lp_dual::*;

/// m rows and n columns of `per` random entries, b so that a point x >= 0 is feasible.
fn random(g: &mut Rng, m: usize, n: usize, per: usize) -> Problem {
    let mut p = Problem { m, n, colptr: vec![0], ..Problem::default() };
    let mut r = vec![0.0; m];
    for _ in 0..n {
        let mut rows: Vec<usize> = (0..per).map(|_| g.below(m as i64) as usize).collect();
        rows.sort_unstable();
        rows.dedup();
        let x = g.int(0, 3);
        for i in rows {
            let v = g.int(1, 9);
            r[i] += v * x;
            p.rowind.push(i);
            p.values.push(v);
        }
        p.colptr.push(p.rowind.len());
        p.c.push(g.int(1, 20));
    }
    (p.rl, p.ru) = (r, vec![INF; m]);
    (p.l, p.u) = (vec![0.0; n], vec![INF; n]);
    p
}

#[test]
fn too_little_room_is_said_and_enough_changes_nothing() {
    let mut g = Rng(5);
    for (m, n, per) in [(1, 1, 1), (3, 5, 2), (30, 50, 4), (120, 200, 6)] {
        let p = random(&mut g, m, n, per);
        let free = solve(&p, &Options::default(), None, &mut || false).unwrap();
        assert_eq!(free.status, Status::Optimal);
        let (mut refused, mut same) = (0, 0);
        for k in 0..60 {
            let room = (1.35f64.powi(k)) as usize - 1;
            match solve(&p, &Options { room, ..Options::default() }, None, &mut || false) {
                Err(e) => {
                    assert_eq!(e, LpError::Room);
                    assert_eq!(same, 0, "{room} is not enough, but less was");
                    refused += 1;
                }
                // (an update without room is made up for by new factors: another path, but an answer like any other)
                Ok(s) => {
                    check(&p, &s);
                    assert!((s.objective - free.objective).abs() <= 1e-6 * free.objective.abs().max(1.0));
                    same += ((s.iterations, &s.x) == (free.iterations, &free.x)) as usize;
                }
            }
        }
        assert!(refused > 5 && same > 5, "{m}: {refused} {same}");
    }
}

#[test]
fn a_stop_at_any_call_of_a_large_problem() {
    // 10^6 entries, solved in no iteration: all calls but a few are made within the passes over the data
    let mut g = Rng(6);
    let mut p = random(&mut g, 1000, 100_000, 10);
    p.rl = vec![-1.0; 1000];
    // (entries of very different sizes: they are scaled)
    p.values.iter_mut().step_by(7).for_each(|v| *v *= 1000.0);
    let mut all = 0;
    let s = solve(&p, &Options::default(), None, &mut || {
        all += 1;
        false
    })
    .unwrap();
    assert_eq!((s.status, s.iterations), (Status::Optimal, 0));
    assert!(all > 50, "{all}");
    let mut stopped = 0;
    for k in 1..=all {
        let mut calls = 0;
        match solve(&p, &Options::default(), None, &mut || {
            calls += 1;
            calls >= k
        }) {
            Err(e) => {
                assert_eq!(e, LpError::Stopped);
                stopped += 1;
            }
            Ok(s) => assert!(matches!(s.status, Status::Cancelled | Status::Optimal)),
        }
        // nothing goes on after a stop but the way back
        assert!(calls <= k + 1, "{k}: {calls}");
    }
    assert!(stopped > 50, "{stopped}");
}
