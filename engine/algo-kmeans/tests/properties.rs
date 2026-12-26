mod common;
use common::*;
use kmeans::*;
use kmeans_check::*;

const EXACT: Options = Options { algorithm: Algorithm::Lloyd, max_iter: 300, tol: 0.0, center_columns: false, stop_on_equal_labels: false };

fn run(x: &[f64], n: usize, d: usize, w: Option<&[f64]>, init: &[f64], k: usize, o: &Options) -> Fit {
    kmeans(&dense(x, n, d), w, init, k, o, &mut { GO }).unwrap()
}

#[test]
fn trials() {
    assert!((1..5000).chain((13..50).map(|e| 1 << e)).all(|k| check_trials(k, default_trials(k))));
}

/// Many draws for few rows: each row is tried once, whatever the order.
#[test]
fn many_draws() {
    let x = [0.0, 1.0, 3.0];
    let mut draws = vec![0.0; 2_000_000];
    draws[1_000_000..].fill(0.999);
    draws[1_000_000 - 1] = 0.05; // from row 1: S = 1, 1, 5, so row 0; the middle of the list still tries row 0 first
    assert_eq!(plus_plus(&dense(&x, 3, 1), None, 2, draws.len(), 0.5, &draws, &mut { GO }), Ok(vec![1, 2]));
    let y = [0.0, 0.0, 1.0, -1.0]; // rows 2 and 3 leave the same potential: the first draw decides
    for (u, row) in [([0.9, 0.3], 3), ([0.3, 0.9], 2)] {
        assert_eq!(plus_plus(&dense(&y, 4, 1), None, 2, 2, 0.0, &u, &mut { GO }), Ok(vec![0, row]));
    }
}

/// Equal weights that are not powers of two: their running sums are rounded, as SPEC.md, Section 4, says. (v * i, rounded once, is the exact sum of i weights rounded.)
#[test]
fn equal_weights_in_seedings() {
    for v in [0.3, 0.1, 0.7, 1.0, 1e-200, 3e100] {
        for n in 2..40 {
            let (w, x) = (vec![v; n], (0..n).map(|i| i.min(1) as f64).collect::<Vec<_>>());
            let p = dense(&x, n, 1);
            let whole = v * n as f64;
            for q in 0..n {
                let u = q as f64 / n as f64;
                let row = (0..n).find(|i| v * (i + 1) as f64 > u * whole).unwrap();
                assert_eq!(plus_plus(&p, Some(&w), 1, 1, u, &[], &mut { GO }), Ok(vec![row]), "{v} {q}/{n}");
                // from row 0 all others are at distance 1
                let (u, whole) = (q as f64 / (n - 1) as f64, v * (n - 1) as f64);
                if u < 1.0 {
                    let row = (0..n).find(|i| v * *i as f64 >= u * whole).unwrap();
                    assert_eq!(plus_plus(&p, Some(&w), 2, 1, 0.0, &[u], &mut { GO }), Ok(vec![0, row]), "{v} {q}/{n}, second row");
                }
            }
        }
    }
    let first = |w: Option<&[f64]>, u| plus_plus(&dense(&[0.0, 1.0, 2.0], 3, 1), w, 1, 1, u, &[], &mut { GO }).unwrap()[0];
    let w = [0.3; 3];
    assert_eq!([first(Some(&w), 1.0 / 3.0), first(Some(&w), 2.0 / 3.0), first(None, 1.0 / 3.0), first(None, 2.0 / 3.0)], [0, 1, 1, 2]);
}

/// Numbers far from 0 with a small spread: the variance in the stop rule must not suffer from the rounding of the mean.
#[test]
fn tolerance_far_from_zero() {
    let stops = |x: &[f64], init: &[f64], tol: f64| [false, true].map(|center_columns| run(x, x.len(), 1, None, init, 2, &Options { tol, max_iter: 1, center_columns, ..EXACT }).stop == Stop::Tolerance);
    // nanoseconds: the centres move by 5308416, tol V = 5301134.2
    let x = [6400.0, 6912.0, 1792.0].map(|t| 1.7e18 + t);
    assert_eq!(stops(&x, &x[..2], 1.0), [false; 2]);
    // V = 1, and the centre b + 4 goes to b + 2; b stays, since the mean b + 1 is rounded to it (with the columns shifted it isn't)
    let b = 2f64.powi(53);
    let x = [0.0, 2.0, 0.0, 2.0, 2.0, 0.0].map(|t| b + t);
    for (tol, right) in [(2.5, false), (3.9, false), (4.0, true), (4.5, true)] {
        assert_eq!(stops(&x, &[b, b + 4.0], tol)[0], right, "{tol}");
    }
}

/// Dense and CSR stop at the same tol, to the last bit.
#[test]
fn same_tolerance() {
    let mut r = Rng(15);
    let mut done = 0;
    let all = size(600, 3000);
    for round in 0..all {
        let (n, d) = (4 + r.below(12), if round % 10 == 0 { 60 + r.below(80) } else { 1 + r.below(9) });
        let mut x: Vec<f64> = (0..n * d).map(|_| if round % 3 == 0 && r.below(3) > 0 { 0.0 } else { r.below(11) as f64 / 10.0 }).collect();
        x[0] = -0.0;
        // some zeros are stored
        let mut s = Sparse::new(&x, d);
        if x[1] == 0.0 && n * d > 1 {
            s = Sparse { starts: (0..=n).map(|i| i * d).collect(), indices: (0..n * d).map(|q| (q % d) as u32).collect(), values: x.clone(), d };
        }
        let init = x[..2 * d].to_vec();
        let go = |p: &Points, tol| kmeans(p, None, &init, 2, &Options { tol, ..EXACT }, &mut { GO }).unwrap();
        let at_once = |tol| go(&dense(&x, n, d), tol).iterations == 1;
        if at_once(0.0) || !at_once(1e6) {
            continue;
        }
        let (mut low, mut high) = (0f64.to_bits(), 1e6f64.to_bits());
        while high - low > 1 {
            let m = (low + high) / 2;
            if at_once(f64::from_bits(m)) { high = m } else { low = m }
        }
        for t in high - 4..high + 4 {
            let tol = f64::from_bits(t);
            assert_eq!(bits(&go(&dense(&x, n, d), tol)), bits(&go(&s.points(), tol)), "round {round}, tol {tol:?}");
        }
        done += 1;
    }
    assert!(done > 2 * all / 3, "{done}");
}

/// SPEC.md, Section 8.
#[test]
fn stale_labels() {
    let x = [20.0, 20.0, 0.0, 1.0, 5.0];
    let init = [15.0, 2.0, 100.0];
    let f = run(&x, 5, 1, None, &init, 3, &EXACT);
    assert_eq!((f.labels, f.inertia, f.centers, f.stop), (vec![0, 0, 1, 1, 2], 0.5, vec![20.0, 0.5, 5.0], Stop::Tolerance)); // the centres stood still
    let f = run(&x, 5, 1, None, &init, 3, &Options { stop_on_equal_labels: true, ..EXACT });
    assert_eq!((f.labels, f.inertia, f.centers, f.iterations), (vec![0, 0, 1, 1, 1], 20.75, vec![20.0, 0.5, 5.0], 2));
}

#[test]
fn heaviest_cluster() {
    let f = run(&[0.0, 0.0, 4.0, 4.0, 4.0], 5, 1, None, &[100.0, 0.0, 4.0], 3, &Options { stop_on_equal_labels: true, ..EXACT });
    assert_eq!((f.centers, f.inertia), (vec![4.0, 0.0, 4.0], 0.0));
    // all at distance 0: nothing is relocated
    let f = run(&[7.0; 4], 4, 1, None, &[7.0, 1.0, 2.0], 3, &EXACT);
    assert_eq!((f.labels, f.centers), (vec![0; 4], vec![7.0; 3]));
}

/// The mean of equal points is the point, so rounding never makes them look apart.
#[test]
fn equal_points() {
    let mut r = Rng(9);
    for _ in 0..3000 {
        let (n, v, d) = (1 + r.below(50), r.unit() - 0.5, 1 + r.below(3));
        let w: Vec<f64> = (0..n).map(|_| r.unit() + 1e-3).collect();
        let x = vec![v; n * d];
        for w in [None, Some(&w[..])] {
            let f = run(&x, n, d, w, &vec![0.0; d], 1, &EXACT);
            assert!(f.centers.iter().all(|c| *c == v) && f.inertia == 0.0);
        }
    }
}

/// With KMEANS_FULL=1 the largest number of them that SPEC.md, Section 3, promises.
#[test]
fn many_equal_points() {
    let n = size(1 << 20, 1 << 24);
    let mut r = Rng(12);
    let w: Vec<f64> = (0..n).map(|_| r.unit() + 1e-3).collect();
    for (v, w) in [(0.1, None), (1.0 / 3.0, Some(&w[..])), (1.7e9 + 0.1, None), (1.0, Some(&w)), (-(2.0 - f64::EPSILON), Some(&w))] {
        let f = run(&vec![v; n], n, 1, w, &[0.0], 1, &EXACT);
        assert_eq!((f.centers[0], f.inertia), (v, 0.0));
    }
}

/// The smallest coordinates and weights that SPEC.md, Section 3, promises it for, beside a point with the largest value.
#[test]
fn small_equal_points() {
    let mut r = Rng(13);
    for round in 0..3000 {
        let top = [1.0, 2f64.powi(-100), 2f64.powi(400), 2f64.powi(-600), 2f64.powi(900)][round % 5];
        let (n, v) = (2 + r.below(50), (1.0 + r.unit()) * 2f64.powi(-350) * top);
        let mut x = vec![v; n];
        x[n - 1] = top;
        let mut w: Vec<f64> = (0..n).map(|_| (1.0 + r.unit()) * 2f64.powi(-(r.below(501) as i32))).collect();
        w[n - 1] = 1.0;
        assert_eq!(run(&x, n, 1, Some(&w), &[0.0, top], 2, &EXACT).centers, [v, top]);
    }
}

/// Many points equally far from their centres, more than are kept at a time: the empty clusters take the first of them.
#[test]
fn many_equally_far() {
    let x: Vec<f64> = (0..9000).map(|i| if i % 3 == 2 { 2.0 } else { (i % 3) as f64 * 4.0 }).collect();
    // all from 2: distances 4, 4, 0
    let f = kmeans(&dense(&x, 9000, 1), None, &[2.0, 50.0, 60.0, 70.0], 4, &Options { max_iter: 1, ..EXACT }, &mut { GO }).unwrap();
    assert_eq!(f.centers[1..], [0.0, 4.0, 0.0]); // rows 0, 1 and 3
}

#[test]
fn never_below_the_optimum() {
    let mut r = Rng(10);
    let mut hits = 0;
    for _ in 0..400 {
        let (n, d) = (3 + r.below(6), 1 + r.below(3));
        let k = 1 + r.below(4.min(n));
        let kind = r.below(3);
        let x = r.matrix(kind, n, d);
        let w: Vec<f64> = (0..n).map(|_| 0.5 + r.unit()).collect();
        let least = optimum(&problem(&x, n, d, Some(&w)), k);
        let mut best = f64::INFINITY;
        for _ in 0..5 {
            let init: Vec<f64> = (0..k).flat_map(|_| { let i = r.below(n); x[i * d..(i + 1) * d].to_vec() }).collect();
            best = best.min(run(&x, n, d, Some(&w), &init, k, &EXACT).inertia);
        }
        assert!(best >= least * (1.0 - 1e-12) - 1e-28, "{best} {least}");
        hits += (best <= least * (1.0 + 1e-12) + 1e-14) as usize;
    }
    println!("the optimum was reached in {hits} of 400");
    assert!(hits > 200);
}

/// The inertia of the labels and centres after t iterations doesn't increase while no cluster is empty.
#[test]
fn inertia_goes_down() {
    let mut r = Rng(11);
    for round in 0..200 {
        let (n, d, k) = (200, 1 + r.below(12), 2 + r.below(8));
        let x = r.matrix(1 + round % 3, n, d);
        let init = x[..k * d].to_vec();
        let mut last = f64::INFINITY;
        for t in 1..15 {
            let f = run(&x, n, d, None, &init, k, &Options { max_iter: t, ..EXACT });
            if (0..k as u32).any(|j| !f.labels.contains(&j)) {
                break;
            }
            assert!(f.inertia <= last * (1.0 + 1e-13), "{round} {t}: {last} {}", f.inertia);
            last = f.inertia;
        }
    }
}

#[test]
fn weights_are_repetitions_and_order_does_not_matter() {
    let mut r = Rng(12);
    let mut done = 0;
    for round in 0..1000 {
        let (n, d, k) = (30, 1 + r.below(4), 2 + r.below(3));
        let x = r.matrix(2, n, d);
        let w: Vec<f64> = (0..n).map(|_| 1.0 + r.below(4) as f64).collect();
        let init = x[..k * d].to_vec();
        let f = run(&x, n, d, Some(&w), &init, k, &EXACT);
        let owner: Vec<usize> = (0..n).flat_map(|i| vec![i; w[i] as usize]).collect();
        let y: Vec<f64> = owner.iter().flat_map(|i| x[i * d..(i + 1) * d].to_vec()).collect();
        let g = run(&y, owner.len(), d, None, &init, k, &EXACT);
        if (0..k as u32).any(|j| !f.labels.contains(&j)) {
            continue;
        }
        done += 1;
        assert_eq!(owner.iter().map(|i| f.labels[*i]).collect::<Vec<_>>(), g.labels);
        assert_eq!(f.iterations, g.iterations);
        assert!(f.centers.iter().zip(&g.centers).all(|(a, b)| (a - b).abs() <= 3e-16), "{round}");
        let mut order: Vec<usize> = (0..n).collect();
        for i in (1..n).rev() {
            order.swap(i, r.below(i + 1));
        }
        let y: Vec<f64> = order.iter().flat_map(|i| x[i * d..(i + 1) * d].to_vec()).collect();
        let v: Vec<f64> = order.iter().map(|i| w[*i]).collect();
        let g = run(&y, n, d, Some(&v), &init, k, &EXACT);
        assert_eq!(order.iter().map(|i| f.labels[*i]).collect::<Vec<_>>(), g.labels);
    }
    assert!(done > 900);
}

/// Powers of two in the values and the weights go through exactly, to the ends of the range.
#[test]
fn magnitudes() {
    let mut r = Rng(13);
    for round in 0..size(60, 300) {
        let (n, d, k) = (20, 1 + r.below(70), 3);
        let x = r.matrix(round % 5, n, d);
        let init = x[..k * d].to_vec();
        let w: Vec<f64> = (0..n).map(|_| r.unit() + 0.01).collect();
        let f = run(&x, n, d, Some(&w), &init, k, &EXACT);
        for (e, ew) in [(-700, 0), (-90, 900), (300, -900), (600, 0), (1000, 20)] {
            let up = |v: &[f64], e: i32| v.iter().map(|x| times_power(*x, e)).collect::<Vec<_>>();
            let (y, v, start) = (up(&x, e), up(&w, ew), up(&init, e));
            for o in [EXACT, elkan(&EXACT)] {
                let g = run(&y, n, d, Some(&v), &start, k, &o);
                assert_eq!((&g.labels, g.iterations, g.stop), (&f.labels, f.iterations, f.stop), "{round} {e}");
                assert_eq!(g.centers, up(&f.centers, e));
                assert_eq!(g.inertia, times_power(f.inertia, 2 * e + ew), "{e} {ew}");
                check_fit(&problem(&y, n, d, Some(&v)), &start, k, &rules(&o), &outcome(&g)).unwrap();
            }
        }
    }
    // the ends themselves
    let m = f64::MAX;
    let f = run(&[m, -m, m, -m], 4, 1, None, &[m, -m], 2, &EXACT);
    assert_eq!((f.labels, f.centers, f.inertia), (vec![0, 1, 0, 1], vec![m, -m], 0.0));
    let f = run(&[m, -m], 2, 1, None, &[m], 1, &EXACT);
    assert_eq!((f.centers, f.inertia), (vec![0.0], f64::INFINITY));
    // rounding must not take a centre to infinity when the column means are added back
    let centred = Options { center_columns: true, ..EXACT };
    let mut r = Rng(14);
    for _ in 0..2000 {
        let x: Vec<f64> = (0..5).map(|_| if r.below(2) == 0 { m } else { m * (r.unit() * 2.0 - 1.0) }).collect();
        assert!(run(&x, 5, 1, None, &[m, 0.0, -m], 3, &centred).centers.iter().all(|c| c.is_finite()));
    }
    // results that are rounded to subnormal numbers, through check/
    for round in 0..size(600, 3000) {
        let (n, d, e) = (2 + r.below(8), 1 + r.below(3), [-1000, -1040, -1050, -1060, -1070][round % 5]);
        let x: Vec<f64> = (0..n * d).map(|_| times_power(r.unit() * 2.0 - 1.0, e)).collect();
        for o in [EXACT, centred] {
            let g = run(&x, n, d, None, &x[..2 * d], 2, &o);
            check_fit(&problem(&x, n, d, None), &x[..2 * d], 2, &rules(&o), &outcome(&g)).unwrap_or_else(|e| panic!("{e}: {x:?} {g:?}"));
        }
    }
    let t = 5e-324;
    let f = run(&[t, 0.0, 9.0 * t], 3, 1, None, &[0.0, 9.0 * t], 2, &EXACT);
    assert_eq!((f.labels, f.inertia), (vec![0, 0, 1], 0.0));
}

/// Equal weights only scale the inertia.
#[test]
fn equal_weights() {
    let x = [0.0, 1.0, 5.0, 9.0];
    let f = run(&x, 4, 1, None, &[0.0, 9.0], 2, &EXACT);
    let g = run(&x, 4, 1, Some(&[3.0; 4]), &[0.0, 9.0], 2, &EXACT);
    assert_eq!((g.labels, g.centers, g.inertia), (f.labels, f.centers, 3.0 * f.inertia));
}

/// Far from the origin the distances keep their accuracy.
#[test]
fn far_away() {
    let x: Vec<f64> = (0..40).map(|i| 1e9 + (i % 2) as f64 * 1e-3 + (i / 2) as f64 * 1e-6).collect();
    let near: Vec<f64> = x.iter().map(|x| x - 1e9).collect();
    let f = run(&x, 40, 1, None, &[x[0], x[1]], 2, &EXACT);
    let g = run(&near, 40, 1, None, &[near[0], near[1]], 2, &EXACT);
    assert_eq!(f.labels, g.labels);
    assert_eq!(f.labels, (0..40).map(|i| i % 2).collect::<Vec<u32>>());
}
