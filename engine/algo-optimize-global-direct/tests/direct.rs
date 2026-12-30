//! DIRECT against the published evaluation counts of Jones, Perttunen and
//! Stuckman (1993), tables 2 and 5, and against an exact replay.
mod common;
mod fixtures;
use common::*;
use fixtures::*;
use nu_opt_global_direct::*;

fn to(p: &Problem, b: DirectOptions, eps: f64, tol: f64) -> DirectResult {
    let o = DirectOptions { eps, f_star: Some(p.min), f_rtol: tol, side_tol: 0.0, volume_tol: 0.0, max_evals: 10_000, ..b };
    direct(&mut |x| (p.f)(x), &p.lo, &p.hi, &o, &mut never()).unwrap()
}

#[test]
fn published_counts() {
    // table 5: evaluations to 0.01 percent for eps = 1e-2 ... 1e-7 (0: over 10000)
    let table5 = [
        [3749, 155, 155, 155, 155, 155],
        [3741, 145, 145, 145, 145, 145],
        [3741, 145, 145, 145, 145, 145],
        [3817, 533, 199, 199, 199, 199],
        [0, 985, 571, 571, 571, 571],
        [191; 6],
        [787, 259, 195, 195, 195, 195],
        [521, 285, 285, 285, 285, 285],
        [1623, 1887, 2967, 3959, 4899, 5747],
    ];
    for (p, row) in problems().iter().zip(table5) {
        for (k, tol) in [1e-2, 1e-4].into_iter().enumerate() {
            assert_eq!(to(p, DirectOptions::original(), 1e-4, tol).evals, p.jones[k], "{}", p.name);
        }
        for (k, eps) in [1e-2, 1e-3, 1e-4, 1e-5, 1e-6, 1e-7].into_iter().enumerate() {
            let r = to(p, DirectOptions::original(), eps, 1e-4);
            if row[k] == 0 {
                assert_eq!(r.stop, DirectStop::Evaluations);
            } else {
                assert_eq!((r.evals, r.stop), (row[k], DirectStop::KnownMinimum), "{} {eps}", p.name);
            }
        }
    }
}

fn hidden(x: &[f64]) -> f64 {
    if x[0] + x[1] < 0.7 {
        f64::NAN
    } else {
        (x[0] - 0.3).powi(2) + 2.0 * (x[1] - 0.25).powi(2) - 1.0
    }
}

#[test]
fn partitions_equal_the_exact_replay() {
    for &(name, form, iters, cells, coverage) in REPLAY {
        let ps = problems();
        let base = if form == "local" { DirectOptions::locally_biased() } else { DirectOptions::original() };
        let o = DirectOptions { max_iters: iters, keep_partition: true, volume_tol: 0.0, side_tol: 0.0, ..base };
        let r = match ps.iter().find(|p| p.name == name) {
            Some(p) => direct(&mut |x| (p.f)(x), &p.lo, &p.hi, &o, &mut never()),
            None => direct(&mut hidden, &[0.0; 2], &[1.0; 2], &o, &mut never()),
        }
        .unwrap();
        assert_eq!((r.evals, r.iterations, r.stop), (cells.len(), iters, DirectStop::Iterations));
        let got = r.partition.as_ref().unwrap();
        for (k, (g, w)) in got.iter().zip(cells).enumerate() {
            assert_eq!((g.index.as_slice(), g.level.as_slice()), (w.0, w.1), "{name} {form} rectangle {k}");
        }
        assert!((r.coverage - coverage).abs() < 1e-15);
        assert_eq!(r.failed, got.iter().filter(|c| c.f.is_none()).count());
        assert_eq!(r.failed > 0, name == "HID");
        // the reported point is the centre of the reported rectangle and has the least value
        let best = got.iter().filter_map(|c| c.f).fold(f64::INFINITY, f64::min);
        assert_eq!((r.f, r.claim), (best, Claim::NoCertificate));
        let b = got.iter().position(|c| c.f == Some(best)).unwrap();
        let v: f64 = got[b].level.iter().map(|&k| 3f64.powi(-(k as i32))).product();
        assert!((r.volume - v).abs() < 1e-15 * v.max(1e-3));
        let s = 3f64.powi(-(*got[b].level.iter().min().unwrap() as i32));
        assert!((r.side - s).abs() < 1e-15);
        for i in 0..r.x.len() {
            assert!(r.lo[i] < r.x[i] && r.x[i] < r.hi[i]);
            assert!((0.5 * (r.lo[i] + r.hi[i]) - r.x[i]).abs() < 1e-14 * 20.0);
        }
    }
}

#[test]
fn stopping_rules() {
    let p = &problems()[6]; // Branin
    let run = |o: DirectOptions| direct(&mut |x| (p.f)(x), &p.lo, &p.hi, &o, &mut never()).unwrap();
    let base = DirectOptions::original();
    let r = run(DirectOptions { volume_tol: 1e-4, ..base });
    assert!(r.stop == DirectStop::Volume && r.volume <= 1e-4 && r.volume > 1e-6);
    let r = run(DirectOptions { side_tol: 1e-2, volume_tol: 0.0, ..base });
    assert_eq!((r.stop, r.side), (DirectStop::Side, 1.0 / 243.0));
    for cap in [1, 4, 5, 6, 100, 101, 102, 1000] {
        let r = run(DirectOptions { max_evals: cap, volume_tol: 0.0, side_tol: 0.0, ..base });
        assert!(r.stop == DirectStop::Evaluations && r.evals <= cap && r.evals + 4 > cap);
    }
    let r = run(DirectOptions { max_iters: 0, ..base });
    assert_eq!((r.x, r.evals, r.side, r.volume), (vec![2.5, 7.5], 1, 1.0, 1.0));
    assert!((r.coverage - 0.5f64.sqrt()).abs() < 1e-15);
    // f* = 0: f_rtol is absolute
    let o = DirectOptions { f_star: Some(0.0), f_rtol: 1e-3, ..base };
    let r = direct(&mut |x| (x[0] - 0.2).powi(2), &[0.0], &[1.0], &o, &mut never()).unwrap();
    assert!(r.stop == DirectStop::KnownMinimum && r.f <= 1e-3);
    // the smallest side is not divided any more
    let o = DirectOptions { volume_tol: 0.0, side_tol: 0.0, max_evals: 100_000, max_iters: 100_000, eps: 0.0, ties: Ties::First, ..base };
    let r = direct(&mut |x| x[0], &[0.0], &[1.0], &o, &mut never()).unwrap();
    // the finest rectangle has the side 3^-33 = 1/5559060566555523, its centre half of that
    let c = direct(&mut |x| (x[0] - 0.5).abs(), &[0.0], &[1.0], &DirectOptions { max_iters: 60, keep_partition: true, max_evals: 20_000, ..o }, &mut never()).unwrap();
    assert_eq!((c.x[0], c.f, c.partition.unwrap()[0].level[0]), (0.5, 0.0, 33));
    assert_eq!((r.side, r.f, r.x[0]), (1.0 / 5559060566555523.0, 0.5 / 5559060566555523.0, 0.5 / 5559060566555523.0));
}

#[test]
fn selection_against_the_definition() {
    // integer data: Definition 4.1 decided over all pairs in rational arithmetic
    let mut s = 1u64;
    let mut rnd = |m: u64| {
        s = s.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
        (s >> 33) % m
    };
    for _ in 0..3000 {
        let n = 1 + rnd(8) as usize;
        let mut d = 0;
        let pts: Vec<(i64, i64)> = (0..n)
            .map(|_| {
                d += 1 + rnd(4) as i64;
                (d, rnd(12) as i64)
            })
            .collect();
        let m = pts.iter().map(|p| p.1).min().unwrap() - rnd(2) as i64;
        let eps = [(0, 1), (1, 4)][rnd(2) as usize];
        // K = a/b
        let want: Vec<usize> = (0..n)
            .filter(|&j| {
                let mut low = (0i64, 1i64);
                let mut high: Option<(i64, i64)> = None;
                for i in 0..n {
                    let (df, dd) = (pts[j].1 - pts[i].1, pts[j].0 - pts[i].0);
                    if dd > 0 && df * low.1 > low.0 * dd {
                        low = (df, dd);
                    }
                    if dd < 0 && high.is_none_or(|h| -df * h.1 < h.0 * -dd) {
                        high = Some((-df, -dd));
                    }
                }
                match high {
                    None => true,
                    // f - K d <= m - eps |m| at the largest K
                    Some(h) => {
                        h.0 > 0 && low.0 * h.1 <= h.0 * low.1 && (pts[j].1 * h.1 - h.0 * pts[j].0) * eps.1 <= (m * eps.1 - eps.0 * m.abs()) * h.1
                    }
                }
            })
            .collect();
        let f: Vec<(f64, f64)> = pts.iter().map(|p| (p.0 as f64, p.1 as f64)).collect();
        let got = potentially_optimal(&f, Some(m as f64), eps.0 as f64 / eps.1 as f64);
        // a value exactly on a line may fall to either side in doubles; these slopes are then equal up to rounding
        if got != want {
            let on_line = |j: usize| (0..n).any(|a| (0..n).any(|b| a != b && a != j && b != j && (pts[a].1 - pts[j].1) * (pts[b].0 - pts[j].0) == (pts[b].1 - pts[j].1) * (pts[a].0 - pts[j].0)));
            for j in (0..n).filter(|j| got.contains(j) != want.contains(j)) {
                assert!(on_line(j) || eps.0 > 0, "{pts:?} {m} {got:?} {want:?}");
            }
        }
    }
    assert_eq!(potentially_optimal(&[(1.0, 1.0), (2.0, 2.0), (3.0, 3.0), (4.0, 9.0)], None, 0.0), [0, 1, 2, 3]);
    assert_eq!(potentially_optimal(&[(1.0, 1.0), (2.0, 3.0), (3.0, 3.0)], None, 0.0), [0, 2]);
    assert_eq!(potentially_optimal(&[(0.001, 1.0), (1.0, 1.0001), (3.0, 3.0)], Some(1.0), 0.01), [1, 2]);
    assert_eq!(potentially_optimal(&[(1.0, -1e308), (2.0, 1e308), (3.0, 1.5e308)], Some(-1e308), 1e-4), [0, 2]);
    // convex, by hand: slopes 0.19e308 and 1.5e308, but the first difference overflows
    assert_eq!(potentially_optimal(&[(0.0, -1.7e308), (10.0, 0.2e308), (11.0, 1.7e308)], None, 0.0), [0, 1, 2]);
    assert!(potentially_optimal(&[], None, 0.0).is_empty());
}

#[test]
fn ties_and_the_locally_biased_form() {
    let run = |b: DirectOptions, it| direct(&mut |x| x[0] + x[1], &[0.0; 2], &[1.0; 2], &DirectOptions { max_iters: it, ..b }, &mut never()).unwrap().evals;
    // iteration 2: the centre-left and the centre-bottom rectangle tie
    let (a, l) = (DirectOptions::original(), DirectOptions::locally_biased());
    assert_eq!((run(a, 1), run(l, 1)), (5, 5));
    assert!(run(a, 6) > run(DirectOptions { ties: Ties::First, ..a }, 6));
    // measured counts of the locally biased form (scipy 1.18.1 has no hook for its order; see RESULTS.md)
    let got: Vec<usize> = problems().iter().map(|p| to(p, l, 1e-4, 1e-4).evals).collect();
    assert_eq!(got, [147, 141, 139, 111, 295, 115, 159, 191, 2043]);
}

#[test]
fn hidden_constraints() {
    let o = DirectOptions { max_evals: 3000, ..DirectOptions::original() };
    let r = direct(&mut hidden, &[0.0; 2], &[1.0; 2], &o, &mut never()).unwrap();
    // on the line x + y = 0.7: x = 0.4, y = 0.3, f = -0.985
    assert!(r.failed > 0 && r.f >= -0.985 - 1e-12 && r.f < -0.985 + 2e-3, "{r:?}");
    assert_eq!(direct(&mut |_| f64::INFINITY, &[0.0], &[1.0], &DirectOptions { max_evals: 99, ..o }, &mut never()), Err(Error::NoFeasiblePoint(99)));
}

#[test]
fn a_failed_point_ties_with_a_good_one() {
    // only the centre fails; its stand-in 0 + 1e-6 |0| equals the other values, and it was sampled first
    let o = DirectOptions { max_iters: 2, keep_partition: true, ..DirectOptions::locally_biased() };
    let mut f = |x: &[f64]| if x[0] == 0.5 { f64::NAN } else { 0.0 };
    let r = direct(&mut f, &[0.0], &[1.0], &o, &mut never()).unwrap();
    let level: Vec<u8> = r.partition.unwrap().iter().map(|c| c.level[0]).collect();
    assert_eq!((level, r.failed), (vec![2, 1, 1, 2, 2], 1));
    // the other way round: rectangle 0 has the good value and comes first
    let mut f = |x: &[f64]| if x[0] == 0.5 { 0.0 } else { f64::NAN };
    let r = direct(&mut f, &[0.0], &[1.0], &o, &mut never()).unwrap();
    let level: Vec<u8> = r.partition.unwrap().iter().map(|c| c.level[0]).collect();
    assert_eq!((level, r.failed), (vec![2, 1, 1, 2, 2], 4));
}

#[test]
fn fixed_variables_and_large_boxes() {
    let o = DirectOptions { max_evals: 500, ..DirectOptions::original() };
    let r = direct(&mut |x| (x[1] - 0.3).powi(2) + x[0] + x[2], &[2.0, 0.0, -1.0], &[2.0, 1.0, -1.0], &o, &mut never()).unwrap();
    assert!(r.x[0] == 2.0 && r.x[2] == -1.0 && (r.x[1] - 0.3).abs() < 1e-3 && r.lo[0] == 2.0 && r.hi[0] == 2.0);
    let r = direct(&mut |x| x[0], &[7.0], &[7.0], &o, &mut never()).unwrap();
    assert_eq!((r.f, r.evals, r.stop, r.side, r.coverage), (7.0, 1, DirectStop::Resolution, 0.0, 0.0));
    let m = f64::MAX;
    let r = direct(&mut |x| (x[0] / m - 0.25).abs(), &[-m], &[m], &o, &mut never()).unwrap();
    assert!((r.x[0] / m - 0.25).abs() < 1e-3 && r.f < 1e-3);
}

#[test]
fn polishing() {
    let p = &problems()[4];
    let o = DirectOptions { max_evals: 700, ..DirectOptions::locally_biased() };
    let (d, l) = direct_polished(&mut |x| (p.f)(x), &p.lo, &p.hi, &o, &LocalOptions::default(), &mut never()).unwrap();
    assert!(d.f > l.f && l.converged && (l.f - p.min).abs() < 1e-13);
    let x = MINIMA[4].1;
    assert!(l.x.iter().zip(x).all(|(a, b)| (a - b).abs() < 1e-6));
}

#[test]
fn errors() {
    let o = DirectOptions::original();
    let run = |lo: &[f64], hi: &[f64], o: DirectOptions| direct(&mut |x| x[0], lo, hi, &o, &mut never()).unwrap_err();
    assert_eq!(run(&[], &[], o), Error::Shape);
    assert_eq!(run(&[0.0], &[1.0, 2.0], o), Error::Shape);
    assert_eq!(run(&[0.0, 2.0], &[1.0, 1.0], o), Error::CrossedBounds(1));
    assert_eq!(run(&[0.0, f64::NAN], &[1.0, 1.0], o), Error::NonFiniteBound(1));
    assert_eq!(run(&[0.0], &[f64::INFINITY], o), Error::NonFiniteBound(0));
    for (b, w) in [
        (DirectOptions { eps: -1.0, ..o }, "eps"),
        (DirectOptions { volume_tol: f64::NAN, ..o }, "volume_tol"),
        (DirectOptions { side_tol: 2.0, ..o }, "side_tol"),
        (DirectOptions { f_rtol: -1.0, ..o }, "f_rtol"),
        (DirectOptions { f_star: Some(f64::NAN), ..o }, "f_star"),
        (DirectOptions { max_evals: 0, ..o }, "max_evals"),
    ] {
        assert_eq!(run(&[0.0], &[1.0], b), Error::BadOption(w));
    }
    let mut left = 50;
    let mut stop = || {
        left -= 1;
        left == 0
    };
    assert_eq!(direct(&mut |x| x[0], &[0.0], &[1.0], &o, &mut stop), Err(Error::Cancelled));
    let bad = LocalOptions { step_tol: 3.0, ..Default::default() };
    assert_eq!(direct_polished(&mut |x| x[0], &[0.0], &[1.0], &o, &bad, &mut never()).unwrap_err(), Error::BadOption("step_tol"));
    assert!(!Error::Cancelled.to_string().is_empty());
}

/// `volume_tol` = 0 means never, also when the volume is below the smallest double.
#[test]
fn no_volume_stop_when_switched_off() {
    let o = DirectOptions { volume_tol: 0.0, max_iters: 100_000, ..DirectOptions::locally_biased() };
    let mut f = |x: &[f64]| x.iter().map(|v| v * v).sum::<f64>();
    let r = direct(&mut f, &[-1.0; 64], &[1.0; 64], &o, &mut never()).unwrap();
    // the side is 3^-13, the first one below 1e-6; the volume 3^-832 underflows
    assert_eq!((r.stop, r.side, r.volume, r.f), (DirectStop::Side, 1.0 / 1594323.0, 0.0, 0.0));
    // the evaluations are an own count
    assert_eq!((r.evals, r.x), (11243, vec![0.0; 64]));
    // the smallest double switches it on again: it stops before the side is reached
    let r = direct(&mut f, &[-1.0; 64], &[1.0; 64], &DirectOptions { volume_tol: 5e-324, ..o }, &mut never()).unwrap();
    assert!(r.stop == DirectStop::Volume && r.volume <= 5e-324 && r.side > 1e-6, "{:?} {}", r.stop, r.volume);
}

/// f has values only the first nine times: the polish gets none, and the result of `direct` is kept.
#[test]
fn polishing_never_loses_the_best_point() {
    let mut n = 0;
    let mut f = |x: &[f64]| {
        n += 1;
        if n <= 9 { x[0] } else { f64::NAN }
    };
    let o = DirectOptions { max_evals: 9, ..DirectOptions::original() };
    let (d, l) = direct_polished(&mut f, &[0.0], &[1.0], &o, &LocalOptions::default(), &mut never()).unwrap();
    // x = 1/2, then 5/6 and 1/6, then around those of 1/6 and so on: the lowest is the leftmost
    assert_eq!((d.evals, d.f), (9, d.x[0]));
    assert_eq!(l, LocalResult { x: d.x, f: d.f, evals: 1, step: d.side, converged: false });
}

/// No number of variables, evaluations or iterations is refused, nor an eps above 1 (only the largest rectangle is then cut).
#[test]
fn no_limits() {
    let o = DirectOptions { max_evals: usize::MAX, max_iters: 1, volume_tol: 0.0, keep_partition: true, ..DirectOptions::original() };
    let r = direct(&mut |x| x[99], &[0.0; 100], &[1.0; 100], &o, &mut never()).unwrap();
    // the centre, and two points along each side
    assert_eq!((r.stop, r.evals, r.partition.unwrap().len()), (DirectStop::Iterations, 201, 201));
    assert!((r.f - 1.0 / 6.0).abs() < 1e-15);
    let run = |eps| direct(&mut |x| (x[0] - 0.3).powi(2) + 1.0, &[0.0], &[1.0], &DirectOptions { eps, max_evals: 99, side_tol: 0.0, ..o }, &mut never()).unwrap();
    assert_eq!((run(1.0), run(f64::MAX)), (run(2.0), run(f64::INFINITY)));
}

/// `watch` sees the state before every iteration, and the run it ends is the one `max_iters` ends there.
#[test]
fn watched() {
    let mut f = |x: &[f64]| if x[0] < 0.4 { f64::NAN } else { (x[0] - 0.6).powi(2) + x[1] };
    let (lo, hi) = ([0.0, 1.0], [1.0, 3.0]);
    for o in [DirectOptions::original(), DirectOptions::locally_biased()] {
        let mut seen = Vec::new();
        let mut watch = |p: &Progress| {
            seen.push((p.x.to_vec(), p.f, p.evals, p.iterations, p.volume, p.side, p.half_diagonal));
            p.iterations == 9
        };
        let r = direct_watched(&mut f, &lo, &hi, &o, &mut watch, &mut never()).unwrap();
        assert_eq!((r.stop, r.iterations, seen.len()), (DirectStop::Watch, 9, 10));
        for (k, s) in seen.into_iter().enumerate() {
            let r = direct(&mut f, &lo, &hi, &DirectOptions { max_iters: k, ..o }, &mut never()).unwrap();
            assert_eq!((&r.x, Some(r.f), r.evals, k, r.volume, r.side), (&s.0, s.1, s.2, s.3, s.4, s.5));
            // two sides whose levels differ by one at most
            let short = r.volume / r.side;
            assert!((s.6 - 0.5 * (r.side * r.side + short * short).sqrt()).abs() < 1e-15);
        }
    }
    // every point failed: the centre, and no value
    let mut last = None;
    let mut watch = |p: &Progress| {
        last = Some((p.x.to_vec(), p.f));
        p.evals > 20
    };
    let e = direct_watched(&mut |_| f64::NAN, &lo, &hi, &DirectOptions::original(), &mut watch, &mut never());
    assert!(matches!(e, Err(Error::NoFeasiblePoint(n)) if n > 20));
    assert_eq!(last, Some((vec![0.5, 2.0], None)));
}
