//! One test for each finding of the reviews that changed the code (32-bit sizes: src/reference.rs and check/wasm32.mjs).
mod common;
use choose_k::*;
use common::*;
use std::cell::Cell;

/// Rows that are constant on 8 long pieces, with values 0.0, 0.1, ..., 0.9.
fn pieces(seed: u64, n: usize, p: usize) -> Matrix {
    let mut r = Rng(seed);
    let mut x = Vec::with_capacity(n * p);
    for _ in 0..n {
        let v: Vec<f64> = (0..8).map(|_| r.below(10) as f64 / 10.0).collect();
        x.extend((0..p).map(|j| v[j * 8 / p]));
    }
    Matrix::new(n, p, x).unwrap()
}

#[test]
fn principal_axes_of_long_equal_pieces() {
    for (n, p, seeds) in [(10, 50_000, 20), (4, 450_000, 6)] {
        for seed in 1..=seeds {
            let x = pieces(seed, n, p);
            let b = Reference::new(&x, Scheme::PrincipalAxes, &go).unwrap_or_else(|e| panic!("{n} {p} seed {seed}: {e}"));
            let ax = b.axes();
            let k = ax.len() / p;
            assert!(k >= 1 && k <= 8.min(n - 1), "{k}");
            for i in 0..k {
                for j in 0..=i {
                    let d: f64 = (0..p).step_by(p / 8).map(|s| (s..s + p / 8).map(|c| ax[i * p + c] * ax[j * p + c]).sum::<f64>()).sum();
                    assert!((d - f64::from(u8::from(i == j))).abs() < 1e-10, "{i} {j} {d}");
                }
            }
        }
    }
}

/// 1-dimensional heaps: `m` equal points at each place.
fn heaps(at: &[f64], m: usize) -> Matrix {
    Matrix::new(at.len() * m, 1, (0..at.len() * m).map(|i| at[i % at.len()]).collect()).unwrap()
}

#[test]
fn heaps_show_in_stop_not_in_the_status() {
    // The same kind of data, k0 heaps, gives every status; `stop` is k0 each time.
    for (at, k, status) in [
        (vec![0.0, 5.0, 11.0], 2, Status::NoneQualified),
        (vec![0.0, 5.0, 10.0], 1, Status::Qualified),
        (vec![0.0, 1.0, 2.0, 3.0, 4.0], 1, Status::Qualified),
        (vec![0.0, 1.0, 50.0, 51.0], 2, Status::Qualified),
    ] {
        for scheme in [Scheme::Ranges, Scheme::PrincipalAxes] {
            for seed in 0..5 {
                let c = gap_km(&heaps(&at, 30), 8, 50, scheme, seed).unwrap().curve;
                assert_eq!(c.stop, Some(Stop { k: at.len(), reason: StopReason::DataZero }));
                assert_eq!(choose(&c.gap, &c.s, Rule::Tibshirani).unwrap(), Choice { k, status }, "{at:?}");
            }
        }
    }
}

#[test]
fn sampling_and_scores_ask_often_on_wide_data() {
    // Pairs of rows +a e_i, -a e_i: one sweep joins the pairs, the next one finds nothing to do.
    let (q, p) = (200, 2000);
    let n = 2 * q;
    let mut x = vec![0.0; n * p];
    for i in 0..q {
        x[2 * i * p + i] = 1.0 + i as f64;
        x[(2 * i + 1) * p + i] = -1.0 - i as f64;
    }
    let x = Matrix::new(n, p, x).unwrap();
    let asked = Cell::new(0usize);
    let c = || {
        asked.set(asked.get() + 1);
        false
    };
    // n * axes * p multiplications in the scores and in one sample; a question for every 2^22 of them.
    let due = n * q * p / (1 << 22);
    let b = Reference::new(&x, Scheme::PrincipalAxes, &c).unwrap();
    assert_eq!(b.axes().len(), q * p);
    // Without this, two sweeps of n questions and one for every 64 rows.
    assert!(asked.get() >= 2 * n + due, "{} questions, {due} due", asked.get());
    asked.set(0);
    b.sample(&vec![0.5; n * p], 0, &c).unwrap();
    assert!(asked.get() >= due, "{} questions, {due} due", asked.get());
}

#[test]
fn a_huge_first_row_hides_nothing() {
    for (x, want) in [
        (vec![1e20, 0.0, 1.0, 1000.0, 1001.0], vec![0, 1, 1, 2, 2]),
        (vec![-1e20, 1.0, 0.0, 1001.0, 1000.0], vec![0, 1, 1, 2, 2]),
        (vec![0.0, 1.0, 1000.0, 1001.0, 1e20], vec![0, 0, 1, 1, 2]),
    ] {
        let x = Matrix::new(5, 1, x).unwrap();
        let l = km(&x, 3).unwrap();
        for i in 0..5 {
            for j in 0..5 {
                assert_eq!(l[i] == l[j], want[i] == want[j], "{:?} {l:?}", x.data());
            }
        }
    }
    // A common offset is still taken away.
    let x = Matrix::new(6, 1, [1.0, 0.0, 2.0, 100.0, 101.0, 102.0].iter().map(|v| v + 1e15).collect()).unwrap();
    let l = km(&x, 2).unwrap();
    assert!((0..6).all(|i| (l[i] == l[0]) == (i < 3)));
}

#[test]
fn values_out_of_range_are_errors() {
    let e = gap_from_ln_w(&[0.0], &[vec![1.7e308], vec![-1.7e308]]);
    assert!(matches!(e, Err(Error::BadParameter(_))), "{e:?}");
    let e = gap_from_ln_w(&[-1.7e308], &[vec![1.7e308]]);
    assert!(matches!(e, Err(Error::BadParameter(_))), "{e:?}");

    let run = Run { items: &[0, 1], labels: &[0, 0] };
    let d = ConsensusMatrix::build(2, &[run], &go).unwrap().distribution(&go).unwrap();
    for num in [0, 1, u32::MAX] {
        assert!(d.count_le(Frac::new(num, 0)).is_err() && d.cdf(Frac::new(num, 0)).is_err());
    }
    assert_eq!((d.count_le(Frac::new(u32::MAX, 1)), d.cdf(Frac::new(0, u32::MAX))), (Ok(1), Ok(0.0)));

    let one = Matrix::new(2, 1, vec![1.0, 2.0]).unwrap();
    assert_eq!(one.select(&vec![1; (1 << 22) + 1]).unwrap().rows(), (1 << 22) + 1);
}

#[test]
fn an_item_in_no_resample_keeps_its_own_cluster() {
    // SPEC.md section 5: two perfect clusters of 3 and item 6, never sampled.
    let run = Run { items: &[0, 1, 2, 3, 4, 5], labels: &[0, 0, 0, 1, 1, 1] };
    let m = ConsensusMatrix::build(7, &[run; 4], &go).unwrap();
    let two = average_linkage(&m, 2, &go).unwrap();
    assert_eq!((two.labels, two.undefined_merges), (vec![0, 0, 0, 0, 0, 0, 1], 0));
    let three = average_linkage(&m, 3, &go).unwrap();
    assert_eq!((three.labels, three.undefined_merges), (vec![0, 0, 0, 1, 1, 1, 2], 0));
    assert_eq!(average_linkage(&m, 1, &go).unwrap().undefined_merges, 1);
}

#[test]
fn many_items_and_many_clusters() {
    let items: Vec<u32> = (0..5100).collect();
    let halves: Vec<u32> = items.iter().map(|i| i % 2).collect();
    let m = ConsensusMatrix::build(5100, &[Run { items: &items, labels: &halves }], &go).unwrap();
    assert_eq!((m.get(5097, 5099), m.get(5098, 5099)), (Some((1, 1)), Some((0, 1))));
    assert_eq!(average_linkage(&m, 2, &go).unwrap().labels, halves);
    // 5100 x 3400 item consensuses.
    let (clusters, item) = m.cluster_item(&items.iter().map(|i| i % 3400).collect::<Vec<_>>(), &go).unwrap();
    assert_eq!((clusters.len(), clusters[0], clusters[3399]), (3400, Some(MeanOver { mean: 1.0, pairs: 1 }), None));
    assert_eq!(item[0][3399], Some(MeanOver { mean: 0.0, pairs: 1 }));
}

/// n rows drawn from a pool of `d` rows, the entries made by `v`.
fn repeated(r: &mut Rng, n: usize, p: usize, d: usize, v: &dyn Fn(&mut Rng) -> f64) -> Matrix {
    let pool: Vec<Vec<f64>> = (0..d).map(|_| (0..p).map(|_| v(r)).collect()).collect();
    Matrix::new(n, p, (0..n).flat_map(|_| pool[r.below(d)].clone()).collect()).unwrap()
}

#[test]
fn kmeans_on_repeated_rows_converges() {
    // sum/size of equal numbers need not be the number: with this as centre the first example never ended.
    let x = Matrix::new(4, 1, vec![1.6, 0.8, 1.6, 1.6]).unwrap();
    for max_iter in [100, 101] {
        let m = lloyd(&x, &[2, 0, 1, 3], max_iter, &go).unwrap();
        assert!(m.converged && m.labels == [0, 1, 0, 0], "{m:?}");
    }
    let mut r = Rng(31);
    let values: [&dyn Fn(&mut Rng) -> f64; 8] = [
        &|r| r.below(17) as f64 / 10.0,
        &|r| r.unit(),
        &|r| r.below(4) as f64,
        &|r| [0.0, 1.0, 1e-16, 3e-17, 1e16][r.below(5)] * (1 + r.below(3)) as f64,
        &|r| r.below(3) as f64 / 3.0 + r.below(3) as f64 * 1e-16,
        // Both signs and neighbouring numbers: a rounded shift of a column makes some of them equal.
        &|r| (0..3).map(|_| (r.below(21) as f64 - 10.0) / 10.0).sum(),
        &|r| (r.below(5) as f64 - 2.0) * (1.0 + r.below(3) as f64 * f64::EPSILON),
        // One sign, and neighbours that a shift by an odd multiple of half their distance rounds to one number.
        &|r| [1.0 + r.below(4) as f64 * f64::EPSILON, f64::EPSILON / 2.0][usize::from(r.below(5) == 0)],
    ];
    let (mut done, mut above) = (0, 0);
    for v in values {
        for _ in 0..4000 {
            let (n, p) = (2 + r.below(24), 1 + r.below(3));
            let d = 1 + r.below(n);
            let x = repeated(&mut r, n, p, d, v);
            let row = |i: usize| &x.data()[i * p..(i + 1) * p];
            let different = (0..n).filter(|&i| (0..i).all(|j| row(i) != row(j))).count();
            let k = 1 + r.below(n);
            let s: Vec<usize> = (0..k).map(|_| r.below(n)).collect();
            let m = lloyd(&x, &s, 1000, &go).unwrap();
            assert!(m.converged, "{x:?} {s:?}");
            assert!((0..n).all(|i| (0..i).all(|j| row(i) != row(j) || m.labels[i] == m.labels[j])), "{x:?} {s:?}");
            // Without underflow a label is missing only when W = 0; so W = 0 when k is at least the number of different rows.
            let (w, used) = within_dispersion(&x, &m.labels, &go).unwrap();
            assert!((used == k && k < different) || w.is_zero(), "{x:?} {s:?}");
            done += 1;
            above += usize::from(k > different);
        }
    }
    println!("COUNT k-means on repeated rows: {done}, k above the number of different rows in {above}");
}

#[test]
fn bootstrap_consensus_of_repeated_values() {
    // The sweep of the second review: 60 values, few different ones; the runs list items more than once.
    let mut r = Rng(32);
    for t in 0..30 {
        let d = [5, 8][t % 2];
        let x = repeated(&mut r, 60, 1, d, &|r| r.below(100) as f64 / 10.0);
        let sets: Vec<Vec<u32>> = (0..20).map(|_| (0..60).map(|_| r.below(60) as u32).collect()).collect();
        for k in 2..=d {
            let m = consensus_for_k(&x, k, &sets, &mut |_, m, k| km(m, k), &go).unwrap();
            for i in 0..60 {
                for j in 0..i {
                    if let Some((together, sampled)) = m.get(i, j) {
                        assert!(x.data()[i] != x.data()[j] || together == sampled, "equal rows {i} {j} are split");
                    }
                }
            }
        }
    }
}

#[test]
fn kmeans_limits_stated_in_the_spec() {
    // Differences below about 2^-537 of the largest entry have squares that round to 0: near points stay together.
    let l = |far: f64| lloyd(&Matrix::new(5, 1, vec![0.0, 1.0, 1000.0, 1001.0, far]).unwrap(), &[0, 4, 3], 100, &go).unwrap();
    assert_eq!(l(1e155).labels, [0, 0, 2, 2, 1]);
    let m = l(1e165);
    assert!(m.converged && m.labels == [0, 0, 0, 0, 1]);
    // No point is away from its centre: the empty cluster stays empty.
    let m = lloyd(&Matrix::new(4, 1, vec![-1.0, -3.0, -3.0, 1.0]).unwrap(), &[3, 0, 1, 2], 100, &go).unwrap();
    assert!(m.converged && m.labels == [1, 2, 2, 0]);
}

#[test]
fn calibrate_has_no_largest_b() {
    let x = Matrix::new(3, 1, vec![0.0, 1.0, 5.0]).unwrap();
    let u = (Frac::new(1, 10), Frac::new(9, 10));
    let run = |ks: &[usize], b: usize| {
        calibrate(&x, ks, &[vec![0, 1, 2]], u, b, Scheme::Ranges, &mut |_, _, _, _| Err("asked".into()), &mut |_, _| Ok(()), &go)
    };
    assert!(matches!(run(&[2], 0), Err(Error::BadParameter(_))));
    assert_eq!(run(&[2; 17], usize::MAX).unwrap_err(), Error::Callback("asked".into()));
}

#[test]
fn kmeans_keeps_neighbouring_rows_apart() {
    // x - c rounds in all these columns; the first two are the examples of the reviews, the last ones have one sign.
    let e = f64::EPSILON;
    for x in [
        vec![-1.0, 1.0, 1.0 + e],
        vec![-0.25, 0.1 + 0.2, 0.3],
        vec![1.0, -1.0, -1.0 - e],
        vec![e / 2.0, 1.0 + 2.0 * e, 1.0 + 3.0 * e],
        vec![-e / 2.0, -1.0 - 2.0 * e, -1.0 - 3.0 * e],
    ] {
        let x = Matrix::new(3, 1, x).unwrap();
        let m = lloyd(&x, &[0, 1, 2], 100, &go).unwrap();
        assert!(m.converged && m.labels == [0, 1, 2], "{x:?} {m:?}");
        let s = maximin_starts(&x, 3, 1, &go).unwrap();
        assert!(within_dispersion(&x, &lloyd(&x, &s, 100, &go).unwrap().labels, &go).unwrap().0.is_zero());
    }
}

#[test]
fn the_curve_ends_at_the_number_of_different_rows() {
    // Before, these curves ran on to K_max with `stop: None`.
    let t = 0.1 + 0.2;
    for (x, different) in [
        (vec![-0.1, -0.1, 0.3, 0.3, t, t], 3),
        (vec![-0.25, -0.25, -0.25, t, t, 0.3, 0.3, 0.3, 0.9, 0.9], 4),
    ] {
        let x = Matrix::new(x.len(), 1, x).unwrap();
        for scheme in [Scheme::Ranges, Scheme::PrincipalAxes] {
            let c = gap_km(&x, different + 2, 10, scheme, 1).unwrap().curve;
            assert_eq!(c.stop, Some(Stop { k: different, reason: StopReason::DataZero }), "{x:?}");
        }
    }
}

#[test]
fn label_vectors_past_the_stop_are_checked_for_length() {
    let x = Matrix::new(3, 1, vec![0.0, 0.0, 1.0]).unwrap();
    let z = Matrix::new(3, 1, vec![0.0, 0.5, 1.0]).unwrap();
    let good = vec![vec![0, 0, 0], vec![0, 0, 1], vec![0, 1, 2]];
    let mut bad = good.clone();
    bad[2] = vec![7];
    let run = |l: &[Vec<u32>], r: &[Vec<u32>]| gap_from_labels(&x, l, &[(z.clone(), r.to_vec())], &go);
    assert_eq!(run(&good, &good).unwrap().curve.stop, Some(Stop { k: 2, reason: StopReason::DataZero }));
    assert_eq!(run(&bad, &good).unwrap_err(), Error::Length("labels", 3, 1));
    assert_eq!(run(&good, &bad).unwrap_err(), Error::Length("labels", 3, 1));
}

#[test]
fn bad_thresholds_are_refused_before_any_clustering() {
    let x = Matrix::new(3, 1, vec![0.0, 1.0, 5.0]).unwrap();
    let sets = [vec![0, 1, 2]];
    for (u1, u2) in [((1, 0), (9, 10)), ((1, 10), (9, 0)), ((1, 2), (1, 2)), ((1, 10), (11, 10))] {
        let u = (Frac::new(u1.0, u1.1), Frac::new(u2.0, u2.1));
        let e = consensus_sweep(&x, &[2], &sets, u.0, u.1, &mut |_, _, _| Err("asked".into()), &go);
        assert!(matches!(e, Err(Error::BadParameter(_))), "{e:?}");
        let e = calibrate(&x, &[2], &sets, u, 1, Scheme::Ranges, &mut |_, _, _, _| Err("asked".into()), &mut |_, _| Ok(()), &go);
        assert!(matches!(e, Err(Error::BadParameter(_))), "{e:?}");
    }
}

// The open remarks of the last two reviews.

#[test]
fn maximin_never_takes_a_row_twice() {
    // Two different rows, three starts: at distance 0 the rows not yet taken are used, lowest index first.
    let x = Matrix::new(3, 1, vec![0.0, 0.0, 1.0]).unwrap();
    assert_eq!(maximin_starts(&x, 3, 0, &go).unwrap(), [0, 2, 1]);
}

#[test]
fn ties_in_k_means_are_those_of_the_computed_distances() {
    // SPEC.md section 4: in exact arithmetic row 3 is as near to one centre as to the other, and the result is [1,0,1,0,1,0].
    let x = Matrix::new(6, 1, vec![1.0, 4.0, 1.0, 2.0, 0.0, 4.0]).unwrap();
    let m = lloyd(&x, &[2, 4], 100, &go).unwrap();
    assert!(m.converged && m.labels == [1, 0, 1, 1, 1, 0], "{m:?}");
}

#[test]
fn what_is_refused_before_the_clustering_and_what_after() {
    let x = Matrix::new(3, 1, vec![0.0, 1.0, 5.0]).unwrap();
    let asked = Cell::new(0);
    let run = |sets: &[Vec<u32>]| {
        asked.set(0);
        let e = consensus_for_k(&x, 1, sets, &mut |_, m, _| { asked.set(asked.get() + 1); Ok(vec![0; m.rows()]) }, &go).unwrap_err();
        (e, asked.get())
    };
    // An empty resample has fewer than k entries; `build`, which knows no k, calls it empty.
    assert!(matches!(run(&[vec![0, 1], vec![]]), (Error::BadParameter(_), 0)));
    assert_eq!(ConsensusMatrix::build(3, &[Run { items: &[], labels: &[] }], &go), Err(Error::Empty("a run")));
    let mut sets = vec![vec![0, 1, 2]; 10];
    sets[9][2] = 3;
    assert_eq!(run(&sets), (Error::BadIndex(3), 9));
}

#[test]
fn the_passes_before_the_real_work_ask_too() {
    // Two rows of 2^22 entries: every pass over the data asks twice.
    let x = Matrix::new(2, 1 << 22, (0..1 << 23).map(|i| (i % 7) as f64).collect()).unwrap();
    let count = |f: &dyn Fn(Cancel)| {
        let asked = Cell::new(0);
        f(&|| { asked.set(asked.get() + 1); false });
        asked.get()
    };
    // The comments say how many there were without these questions.
    assert!(count(&|c| { Reference::new(&x, Scheme::Ranges, c).unwrap(); }) >= 2); // 0
    assert!(count(&|c| { Reference::new(&x, Scheme::PrincipalAxes, c).unwrap(); }) >= 18); // 11
    assert!(count(&|c| { maximin_starts(&x, 1, 0, c).unwrap(); }) >= 7); // 1
    assert!(count(&|c| { lloyd(&x, &[0], 1, c).unwrap(); }) >= 8); // 2
    // And they are listened to.
    for scheme in [Scheme::Ranges, Scheme::PrincipalAxes] {
        assert_eq!(Reference::new(&x, scheme, &|| true).unwrap_err(), Error::Cancelled);
    }
}

#[test]
fn logarithms_with_a_square_that_overflows_are_refused() {
    // s = 1.2e200 would be a number, its square is not.
    assert!(matches!(gap_from_ln_w(&[0.0], &[vec![1e200], vec![-1e200]]), Err(Error::BadParameter(_))));
    assert_eq!(gap_from_ln_w(&[0.0], &[vec![1e153], vec![-1e153]]).unwrap().sd, [1e153]);
}

#[test]
fn thresholds_are_compared_by_value_but_eq_by_the_two_numbers() {
    assert_ne!(Frac::new(2, 4), Frac::new(1, 2));
    let sets = Run { items: &[0, 1], labels: &[0, 0] };
    let other = Run { items: &[0, 1], labels: &[0, 1] };
    let d = ConsensusMatrix::build(2, &[sets, other], &go).unwrap().distribution(&go).unwrap();
    assert_eq!((d.count_le(Frac::new(1, 2)), d.count_le(Frac::new(2, 4))), (Ok(1), Ok(1)));
}
