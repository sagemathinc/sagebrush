mod common;
use common::*;
use choose_k::*;

type Runs = Vec<(Vec<u32>, Vec<u32>)>;

fn random_runs(r: &mut Rng, n: usize, h: usize, k: usize, share: f64) -> Runs {
    (0..h)
        .map(|_| {
            let mut i: Vec<u32> = (0..n as u32).filter(|_| r.unit() < share).collect();
            if i.is_empty() {
                i.push(0);
            }
            let l = i.iter().map(|_| r.below(k) as u32).collect();
            (i, l)
        })
        .collect()
}
fn build(n: usize, runs: &Runs) -> Result<ConsensusMatrix, Error> {
    ConsensusMatrix::build(n, &runs.iter().map(|(i, l)| Run { items: i, labels: l }).collect::<Vec<_>>(), &go)
}
fn naive(n: usize, runs: &Runs, i: usize, j: usize) -> (u32, u32) {
    let _ = n;
    let mut c = (0, 0);
    for (it, l) in runs {
        let f = |x: usize| it.iter().position(|&v| v as usize == x).map(|p| l[p]);
        if let (Some(a), Some(b)) = (f(i), f(j)) {
            c.1 += 1;
            c.0 += u32::from(a == b);
        }
    }
    c
}

#[test]
fn matrix_equals_triple_loop() {
    let mut r = Rng(1);
    for t in 0..60 {
        let n = 2 + r.below(20);
        let h = [1, 3, 63, 64, 65, 130][t % 6];
        let k = [1, 2, 3, 5, 9, 17][(t / 6) % 6];
        let runs = random_runs(&mut r, n, h, k, [0.3, 0.8, 1.0][t % 3]);
        let m = build(n, &runs).unwrap();
        for i in 0..n {
            assert_eq!(m.get(i, i), Some((1, 1)));
            for j in 0..n {
                if i != j {
                    let c = naive(n, &runs, i, j);
                    assert_eq!(m.get(i, j), (c.1 > 0).then_some(c));
                    assert_eq!(m.get(i, j), m.get(j, i));
                }
            }
        }
        // New names inside every run, and a repeated item with its own label, change nothing.
        let other: Runs = runs
            .iter()
            .map(|(i, l)| {
                let a = r.next() as u32 | 1;
                let mut i = i.clone();
                let mut l: Vec<u32> = l.iter().map(|v| (v + 3).wrapping_mul(a)).collect();
                i.push(i[0]);
                l.push(l[0]);
                (i, l)
            })
            .collect();
        assert_eq!(build(n, &other).unwrap(), m);
    }
}

#[test]
fn perfect_consensus() {
    for k in 2..6u32 {
        let l: Vec<u32> = (0..30).map(|i| i % k).collect();
        let runs: Runs = vec![((0..30).collect(), l.clone()); 7];
        let m = build(30, &runs).unwrap();
        let d = m.distribution(&go).unwrap();
        assert_eq!(d.values().iter().map(|v| (v.0.num, v.0.den)).collect::<Vec<_>>(), [(0, 1), (1, 1)]);
        assert_eq!(d.ambiguous(Frac::new(1, 10), Frac::new(9, 10)).unwrap(), (0, 435));
        assert_eq!(d.area_printed(), 1.0);
        assert!((d.area_step() - d.values()[0].1 as f64 / 435.0).abs() < 1e-15);
        let p = average_linkage(&m, k as usize, &go).unwrap();
        assert_eq!(p.labels, l);
        assert!(p.merges.iter().all(|x| x.height == Some(0.0)));
        let (c, i) = m.cluster_item(&l, &go).unwrap();
        assert!(c.iter().all(|c| c.unwrap().mean == 1.0));
        assert!((0..30).all(|t| (0..k as usize).all(|q| i[t][q].unwrap().mean == f64::from(u8::from(l[t] as usize == q)))));
    }
}

#[test]
fn undefined_pairs_are_left_out() {
    // 0,1 together always; 2,3 together always; the halves never meet.
    let runs: Runs = vec![(vec![0, 1], vec![0, 0]), (vec![2, 3], vec![5, 5])];
    let m = build(4, &runs).unwrap();
    assert_eq!((m.get(0, 1), m.get(0, 2), m.get(9, 0)), (Some((1, 1)), None, None));
    let d = m.distribution(&go).unwrap();
    assert_eq!((d.defined(), d.undefined(), d.area_step()), (2, 4, 0.0));
    assert_eq!(d.count_le(Frac::new(0, 1)).unwrap(), 0);
    let p = average_linkage(&m, 1, &go).unwrap();
    assert_eq!((p.undefined_merges, p.merges[2].height), (1, None));
    assert_eq!(average_linkage(&m, 2, &go).unwrap().labels, [0, 0, 1, 1]);
    let (c, i) = m.cluster_item(&[0, 1, 1, 1], &go).unwrap();
    assert_eq!(c, [None, Some(MeanOver { mean: 1.0, pairs: 1 })]);
    assert_eq!((i[0][0], i[0][1]), (None, Some(MeanOver { mean: 1.0, pairs: 1 })));
    let lonely: Runs = vec![(vec![0], vec![0]), (vec![1], vec![0])];
    assert_eq!(build(2, &lonely).unwrap().distribution(&go), Err(Error::NoDefinedPair));
}

#[test]
fn thresholds_are_exact() {
    // Ten runs; pair (0,1) together t times.
    for t in 0..=10u32 {
        let runs: Runs = (0..10).map(|h| (vec![0, 1], vec![0, u32::from(h >= t)])).collect();
        let d = build(2, &runs).unwrap().distribution(&go).unwrap();
        for a in 0..10 {
            let inside = t > a && t <= 9.max(a + 1);
            assert_eq!(d.ambiguous(Frac::new(a, 10), Frac::new(9.max(a + 1), 10)).unwrap().0, u64::from(inside));
        }
    }
    let d = build(2, &vec![(vec![0, 1], vec![0, 0])]).unwrap().distribution(&go).unwrap();
    for (a, b) in [((1, 2), (1, 2)), ((0, 0), (1, 1)), ((1, 2), (3, 2)), ((2, 3), (1, 3)), ((0, 1), (1, 0))] {
        assert!(d.ambiguous(Frac::new(a.0, a.1), Frac::new(b.0, b.1)).is_err());
    }
}

#[test]
fn areas_against_integration() {
    let mut r = Rng(3);
    for _ in 0..50 {
        let n = 3 + r.below(15);
        let h = 1 + r.below(12);
        let runs = random_runs(&mut r, n, h, 3, 0.8);
        let Ok(d) = build(n, &runs).unwrap().distribution(&go) else { continue };
        // The CDF is constant between multiples of 1/27720 (a multiple of 1..=12): the midpoint rule is exact.
        let c = 27720u32;
        let step: f64 = (0..c).map(|t| d.cdf(Frac::new(2 * t + 1, 2 * c)).unwrap()).sum::<f64>() / c as f64;
        assert!((step - d.area_step()).abs() < 1e-11);
        let mut want = 0.0;
        for w in d.values().windows(2) {
            want += (w[1].0.value() - w[0].0.value()) * d.cdf(w[1].0).unwrap();
        }
        assert!((want - d.area_printed()).abs() < 1e-13);
    }
}

#[test]
fn printed_area_can_fall_when_clusterings_are_nested() {
    // k = 2: {0,1}{2,3} in both runs. k = 3 splits a cluster of it, a different one in each run.
    let two: Runs = vec![(vec![0, 1, 2, 3], vec![0, 0, 1, 1]); 2];
    let three: Runs = vec![(vec![0, 1, 2, 3], vec![0, 2, 1, 1]), (vec![0, 1, 2, 3], vec![0, 0, 1, 2])];
    let a = build(4, &two).unwrap().distribution(&go).unwrap();
    let b = build(4, &three).unwrap().distribution(&go).unwrap();
    assert!(b.area_printed() < a.area_printed());
    assert!(b.area_step() > a.area_step());
}

#[test]
fn delta_conventions() {
    let a = [0.4, 0.6, 0.66, 0.33];
    let same = |x: Vec<Option<f64>>, y: [Option<f64>; 4]| x.iter().zip(y).for_each(|(x, y)| match (x, y) {
        (Some(x), Some(y)) => assert!((x - y).abs() < 1e-12, "{x} {y}"),
        (x, y) => assert_eq!(*x, y),
    });
    same(delta(&a, DeltaIndex::AsPrinted, false), [Some(0.4), Some(0.1), Some(-0.5), None]);
    same(delta(&a, DeltaIndex::Shifted, false), [Some(0.4), Some(0.5), Some(0.1), Some(-0.5)]);
    same(delta(&[0.4, 0.2, 0.3, 0.8], DeltaIndex::Shifted, true), [Some(0.4), Some(-0.5), Some(-0.25), Some(1.0)]);
    same(delta(&[0.4, 0.2, 0.3, 0.8], DeltaIndex::AsPrinted, true), [Some(0.4), Some(-0.25), Some(1.0), None]);
    assert_eq!(delta(&[0.0, 1.0, 0.0], DeltaIndex::Shifted, false), [Some(0.0), None, Some(-1.0)]);
    assert!(delta(&[], DeltaIndex::Shifted, false).is_empty());
}

/// Average linkage by the definition: every mean from scratch in exact fractions, smallest (i, j) on ties.
fn naive_linkage(m: &ConsensusMatrix, k: usize) -> Vec<u32> {
    let mut c: Vec<Vec<usize>> = (0..m.items()).map(|i| vec![i]).collect();
    while c.len() > k {
        let mut best: Option<(u128, u128, usize, usize)> = None;
        for i in 0..c.len() {
            for j in i + 1..c.len() {
                let (mut s, mut w) = (0u128, 0u128);
                for &a in &c[i] {
                    for &b in &c[j] {
                        if let Some((t, d)) = m.get(a, b) {
                            // 27720 is a multiple of every d <= 12.
                            s += (d - t) as u128 * 27720 / d as u128;
                            w += 1;
                        }
                    }
                }
                let less = match best {
                    None => true,
                    Some((bs, bw, _, _)) => w > 0 && (bw == 0 || s * bw < bs * w),
                };
                if less {
                    best = Some((s, w, i, j));
                }
            }
        }
        let (_, _, i, j) = best.unwrap();
        let g = c.remove(j);
        c[i].extend(g);
    }
    let mut l = vec![0; m.items()];
    // Clusters stay ordered by smallest item, so this is numbering by first appearance.
    c.iter().enumerate().for_each(|(q, g)| g.iter().for_each(|&i| l[i] = q as u32));
    l
}

#[test]
fn linkage_equals_definition() {
    let mut r = Rng(8);
    let mut count = 0;
    for t in 0..400 {
        let n = 2 + r.below(14);
        let h = 1 + r.below(12);
        // Few runs and few labels: many exact ties and undefined pairs.
        let runs = random_runs(&mut r, n, h, 1 + t % 4, [0.25, 0.6, 1.0][t % 3]);
        let m = build(n, &runs).unwrap();
        for k in 1..=n {
            assert_eq!(average_linkage(&m, k, &go).unwrap().labels, naive_linkage(&m, k), "case {t}, k {k}");
            count += 1;
        }
    }
    println!("COUNT linkage against the definition: {count} partitions equal");
}

#[test]
fn smallest_ambiguity_first_on_ties() {
    assert_eq!(suggest_k(&[(2, (3, 9)), (3, (1, 3)), (4, (2, 9)), (5, (4, 18))]).unwrap(), 4);
    assert_eq!(suggest_k(&[(2, (0, 9)), (3, (0, 3))]).unwrap(), 2);
    assert!(suggest_k(&[]).is_err() && suggest_k(&[(2, (0, 0))]).is_err());
}

#[test]
fn sweep_and_calibration() {
    let mut r = Rng(77);
    // Three centres at equal distances: k = 2 is unstable.
    let x = blobs(&mut r, 3, 15, 3, 50.0);
    let sets: Vec<Vec<u32>> = (0..40)
        .map(|_| starts_from_uniforms(45, &(0..36).map(|_| r.unit()).collect::<Vec<_>>()).unwrap().iter().map(|&i| i as u32).collect())
        .collect();
    let u = (Frac::new(1, 10), Frac::new(9, 10));
    let c = calibrate(&x, &[2, 3, 4, 5], &sets, u, 6, Scheme::PrincipalAxes, &mut |_, _, m, k| km(m, k), &mut |b, u| {
        let mut r = Rng(b as u64);
        u.iter_mut().for_each(|v| *v = r.unit());
        Ok(())
    }, &go).unwrap();
    assert_eq!(c[1].observed.0, 0);
    assert_eq!(suggest_k(&c.iter().map(|c| (c.k, c.observed)).collect::<Vec<_>>()).unwrap(), 3);
    assert!(c[1].null.len() == 6 && c[1].at_most_observed == 0 && c[1].null_mean > 0.0);
    let m = consensus_for_k(&x, 3, &sets, &mut |_, m, k| km(m, k), &go).unwrap();
    let l = average_linkage(&m, 3, &go).unwrap().labels;
    assert!((0..45).all(|i| l[i] as usize == i / 15));
    assert!(consensus_for_k(&x, 37, &sets, &mut |_, m, k| km(m, k), &go).is_err());
    assert!(consensus_for_k(&x, 0, &sets, &mut |_, m, k| km(m, k), &go).is_err());
    assert!(matches!(consensus_for_k(&x, 2, &sets, &mut |_, m, _| Ok((0..m.rows() as u32).collect()), &go), Err(Error::TooManyClusters(..))));
    assert!(consensus_sweep(&x, &[], &sets, u.0, u.1, &mut |_, m, k| km(m, k), &go).is_err());
    assert!(consensus_for_k(&x, 2, &[], &mut |_, m, k| km(m, k), &go).is_err());
}

#[test]
fn refused_input() {
    let b = |n, i: Vec<u32>, l: Vec<u32>| build(n, &vec![(i, l)]);
    assert!(matches!(b(3, vec![], vec![]), Err(Error::Empty(_))));
    assert!(matches!(b(3, vec![0, 1], vec![0]), Err(Error::Length(..))));
    assert_eq!(b(3, vec![0, 3], vec![0, 0]), Err(Error::BadIndex(3)));
    assert_eq!(b(3, vec![0, 1, 0], vec![0, 0, 1]), Err(Error::ConflictingLabels(0, 0)));
    assert!(b(1, vec![0], vec![0]).is_err() && b(0, vec![0], vec![0]).is_err());
    assert!(build(3, &vec![]).is_err());
    let run = Run { items: &[0, 1], labels: &[0, 0] };
    // The largest count of 2 bytes; the map branch of the distribution is used.
    let m = ConsensusMatrix::build(2, &vec![run; 65535], &go).unwrap();
    assert_eq!(m.get(0, 1), Some((65535, 65535)));
    assert_eq!(m.distribution(&go).unwrap().area_step(), 0.0);
    assert_eq!(ConsensusMatrix::build(2, &[run], &|| true), Err(Error::Cancelled));
    assert!(average_linkage(&m, 0, &go).is_err() && average_linkage(&m, 3, &go).is_err());
    assert_eq!(average_linkage(&m, 1, &|| true), Err(Error::Cancelled));
    assert!(m.cluster_item(&[0], &go).is_err());
}

#[test]
fn more_runs_than_two_bytes_count() {
    // The same 7 runs, 1 and 10000 times: the same matrix, so the same everything, from counts of 4 bytes.
    let mut r = Rng(5);
    let runs = random_runs(&mut r, 9, 7, 3, 0.7);
    let (few, many) = (build(9, &runs).unwrap(), build(9, &runs.iter().cycle().take(70000).cloned().collect::<Vec<_>>()).unwrap());
    let mut top = 0;
    for i in 0..9 {
        for j in i + 1..9 {
            assert_eq!(many.get(i, j), few.get(i, j).map(|(t, s)| (10000 * t, 10000 * s)));
            top = top.max(many.get(i, j).map_or(0, |c| c.1));
        }
    }
    assert!(top >= 50000);
    assert_eq!(many.distribution(&go), few.distribution(&go));
    for k in 1..=9 {
        assert_eq!(average_linkage(&many, k, &go), average_linkage(&few, k, &go));
    }
    // Counts above 65535.
    let run = Run { items: &[0, 1, 2], labels: &[0, 0, 1] };
    let apart = Run { items: &[0, 1, 2], labels: &[0, 1, 1] };
    let mut all = vec![run; 65537];
    all.push(apart);
    let m = ConsensusMatrix::build(3, &all, &go).unwrap();
    assert_eq!((m.get(0, 1), m.get(1, 2), m.get(0, 2)), (Some((65537, 65538)), Some((1, 65538)), Some((0, 65538))));
    let l = average_linkage(&m, 2, &go).unwrap();
    assert!(l.exact && l.labels == [0, 0, 1] && l.merges[0].height == Some(1.0 / 65538.0));
}

#[test]
fn both_branches_of_the_distribution_agree() {
    let mut r = Rng(4);
    // 2100 runs: more than the table takes. The same runs give the values through get().
    let runs = random_runs(&mut r, 12, 2100, 3, 0.9);
    let m = build(12, &runs).unwrap();
    let mut v: Vec<(u32, u32)> = vec![];
    (0..12).for_each(|i| (i + 1..12).for_each(|j| v.extend(m.get(i, j))));
    assert!(v.iter().any(|x| x.1 > 0));
    let d = m.distribution(&go).unwrap();
    for t in 0..=100 {
        assert_eq!(d.count_le(Frac::new(t, 100)).unwrap(), v.iter().filter(|x| x.0 * 100 <= t * x.1).count() as u64);
    }
}
