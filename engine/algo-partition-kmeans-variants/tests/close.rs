//! What check/ let through before round 4: wrong labels where the rows are close together beside the size of the numbers, in direction or in all columns but one.
mod common;
use common::*;
use kmeans_variants_check::*;

fn refused<T: std::fmt::Debug>(r: Result<T, String>, why: &str) {
    assert!(r.is_err(), "{why}: {r:?}");
}
fn unit(v: &[f64]) -> Vec<f64> {
    let l = v.iter().map(|x| x * x).sum::<f64>().sqrt();
    v.iter().map(|x| x / l).collect()
}
fn square(a: &[f64], b: &[f64]) -> f64 {
    a.iter().zip(b).map(|(a, b)| (a - b).powi(2)).sum()
}
fn cosine(a: &[f64], b: &[f64]) -> f64 {
    a.iter().zip(b).map(|(a, b)| a * b).sum()
}

/// Rows (1, 0), (1, t), (1, 10 t), (1, 11 t), from the first and the third.
#[test]
fn directions_by_hand() {
    for t in [3e-9, 1e-9, 1e-10, 1e-12] {
        let p = Ball { x: vec![1.0, 0.0, 1.0, t, 1.0, 10.0 * t, 1.0, 11.0 * t], n: 4, d: 2, k: 2, w: None, start: vec![1.0, 0.0, 1.0, 10.0 * t], o: Default::default() };
        for most in [1, 300] {
            let p = Ball { o: kmeans_variants::SphericalOptions { max_iter: most, tol: 0.0 }, ..p.clone() };
            let good = p.run();
            assert_eq!((&good.labels[..], p.check(&good).is_ok()), (&[0, 0, 1, 1][..], true), "{t}");
            for (labels, a, b) in [([1, 1, 0, 0], 10.5, 0.5), ([0, 1, 0, 1], 5.0, 6.0), ([0, 0, 0, 0], 5.5, 10.0)] {
                for iterations in 1..=most.min(2) {
                    let bad = kmeans_variants::Spherical { labels: labels.to_vec(), centers: [unit(&[1.0, a * t]), unit(&[1.0, b * t])].concat(), iterations, ..good.clone() };
                    refused(p.check(&bad), "close directions");
                }
            }
        }
    }
}

/// Labels by the largest computed cosine: the rule of the first draft. Six rows (1, s u, s v), one iteration.
#[test]
fn directions_by_the_cosine() {
    let mut r = Rng(41);
    for s in [1e-7, 1e-8, 1e-9] {
        let mut wrong = 0;
        for _ in 0..200 {
            let x: Vec<f64> = (0..6).flat_map(|_| [1.0, s * r.unit(), s * r.unit()]).collect();
            let p = Ball { start: x[..6].to_vec(), x, n: 6, d: 3, k: 2, w: None, o: kmeans_variants::SphericalOptions { max_iter: 1, tol: 0.0 } };
            let good = p.run();
            assert!(p.check(&good).is_ok(), "{p:?}");
            let y: Vec<Vec<f64>> = p.x.chunks(3).map(unit).collect();
            let label = |c: &[Vec<f64>]| -> Vec<u32> { y.iter().map(|y| u32::from(cosine(y, &c[1]) > cosine(y, &c[0]))).collect() };
            let mut c = y[..2].to_vec();
            let old = label(&c);
            for (j, c) in c.iter_mut().enumerate() {
                let mine = || y.iter().zip(&old).filter(|(_, l)| **l == j as u32).map(|(y, _)| y);
                if mine().next().is_some() {
                    *c = unit(&(0..3).map(|f| mine().map(|y| y[f]).sum()).collect::<Vec<_>>());
                }
            }
            let labels = label(&c);
            // only a result that is wrong beyond doubt: some row is clearly nearer to the other centre, or the centres are others
            let clear = labels.iter().zip(&y).any(|(l, y)| square(y, &c[*l as usize]).sqrt() > square(y, &c[1 - *l as usize]).sqrt() + 1e-3 * s)
                || c.concat().iter().zip(&good.centers).any(|(a, b)| (a - b).abs() > 1e-3 * s);
            if clear {
                wrong += 1;
                refused(p.check(&kmeans_variants::Spherical { labels, centers: c.concat(), ..good }), "labels by the cosine");
            }
        }
        println!("s = {s:e}: {wrong} of 200 were wrong");
        assert!(wrong > if s > 5e-8 { 10 } else { 150 }, "{s}: {wrong}");
    }
}

fn mini(x: &[f64], start: &[f64], rows: &[u32]) -> Mini {
    let o = kmeans_variants::MiniBatchOptions { reassignment_ratio: 0.0, ..Default::default() };
    Mini { x: x.to_vec(), n: x.len() / 2, d: 2, k: 2, w: None, start: start.to_vec(), counts: None, rows: rows.to_vec(), ends: vec![rows.len()], picks: vec![], o }
}

/// The rows differ in the second column only, by little beside the first.
#[test]
fn one_large_column() {
    for (big, t) in [(1e12, 0.01), (1e9, 1e-5), (1.0, 1e-14), (1e6, 1e-3), (1e12, 1e-9), (1e200, 1e60)] {
        let x = [big, 0.0, big, t];
        let m = mini(&x, &x, &[0, 1]);
        let good = m.run();
        assert_eq!(m.check(&good), Ok(Verdict::Clear));
        assert_eq!((&good.centers[..], &good.labels[..]), (&x[..], &[0, 1][..]));
        refused(m.check(&kmeans_variants::MiniBatch { centers: vec![big, t, big, 0.0], labels: vec![1, 0], ..good }), "centres exchanged");

        let b = Bi { x: x.to_vec(), n: 2, d: 2, k: 2, w: None, draws: vec![0.0, 0.5], o: Default::default() };
        let good = b.run();
        assert_eq!(b.check(&good), Ok(Verdict::Clear));
        let mut bad = bi_result(&good);
        bad.labels.reverse();
        bad.centers = vec![big, t, big, 0.0];
        bad.node_centers.splice(2.., bad.centers.clone());
        let q = Cuts { k: 2, draws: &b.draws, trials: 1, max_iter: 300, tol: 0.0, absolute: false, by_size: false };
        refused(check_bisecting(&b.problem(), &q, &bad), "sides exchanged");
    }
    // the step made with labels 0 1 0 1
    let m = mini(&[1e12, 0.0, 1e12, 1e-3, 1e12, 1e-2, 1e12, 1.1e-2], &[1e12, 0.0, 1e12, 1e-2], &[0, 1, 2, 3]);
    let good = m.run();
    assert_eq!((m.check(&good), &good.labels[..], &good.counts[..]), (Ok(Verdict::Clear), &[0, 0, 1, 1][..], &[2.0, 2.0][..]));
    let bad = kmeans_variants::MiniBatch { centers: vec![1e12, 5e-3, 1e12, 6e-3], labels: vec![0, 0, 1, 1], inertia: 8.2e-5, ..good };
    refused(m.check(&bad), "a step with other labels");
}

/// A centre whose small column is wrong; the other column is large.
#[test]
fn a_small_column() {
    let m = mini(&[1.0, 1e-30, 1.0, 3e-30, 2.0, 0.0], &[1.0, 0.0, 2.0, 0.0], &[0, 1, 2]);
    let good = m.run();
    assert_eq!(m.check(&good), Ok(Verdict::Clear));
    let bad = kmeans_variants::MiniBatch { centers: vec![1.0, 1e-30, 2.0, 0.0], ..good };
    refused(m.check(&bad), "half the small column");
    let p = Ball { x: vec![1.0, 1e-20, 1.0, 3e-20], n: 2, d: 2, k: 1, w: None, start: vec![1.0, 1.0], o: Default::default() };
    let good = p.run();
    assert!(p.check(&good).is_ok());
    refused(p.check(&kmeans_variants::Spherical { centers: vec![1.0, 1e-20], ..good }), "half the small column of a direction");
}

/// Allowances that were a part of the largest number: the smoothed inertia, the draw of a start row, two points that differ, a huge row beside another.
#[test]
fn small_beside_large() {
    let o = kmeans_variants::MiniBatchOptions { reassignment_ratio: 0.0, ..Default::default() };
    let m = Mini { x: vec![0.0, 1e-13, 1.0], n: 3, d: 1, k: 2, w: None, start: vec![0.0, 1.0], counts: None, rows: vec![0, 1, 1], ends: vec![1, 2, 3], picks: vec![], o };
    let good = m.run();
    assert_eq!(m.check(&good), Ok(Verdict::Clear));
    for part in [0.0, 0.5, 2.0] {
        refused(m.check(&kmeans_variants::MiniBatch { smoothed: good.smoothed.map(|e| part * e), ..good.clone() }), "smoothed inertia");
    }
    // the draw 0 takes row 0, and 2e-16 of the whole row 1, not row 2
    let b = Bi { x: vec![0.0, 1.0, 2.0, 9.0], n: 4, d: 1, k: 2, w: Some(vec![1e-16, 1e-15, 1e-15, 1.0]), draws: vec![2e-16, 0.999], o: Default::default() };
    let good = b.run();
    assert_eq!((b.check(&good), good.splits[0].start), (Ok(Verdict::Clear), [1, 3]));
    let mut bad = good.clone();
    bad.splits[0].start = [2, 3];
    refused(b.check(&bad), "another row drawn");
    // 0 and 1e-125 differ
    let b = Bi { x: vec![0.0, 1e-125, 1.0], n: 3, d: 1, k: 3, w: None, draws: vec![0.0, 0.99, 0.0, 0.5], o: Default::default() };
    assert_eq!((b.check(&b.run()), b.run().sizes), (Ok(Verdict::Clear), vec![1, 1, 1]));
    let two = Bi { k: 2, draws: b.draws[..2].to_vec(), ..b.clone() }.run();
    refused(b.check(&two), "a cluster too few");
    // a prediction beside a huge row
    let f = bi_result(&Bi { x: vec![0.0, 1.0], n: 2, d: 1, k: 2, w: None, draws: vec![0.0, 0.5], o: Default::default() }.run());
    let y = Problem { x: &[0.9, 1e300], n: 2, d: 1, w: None };
    assert_eq!(check_predict(&f.nodes, &f.node_centers, &y, &[1, 1], &[1, 1]), Ok(()));
    refused(check_predict(&f.nodes, &f.node_centers, &y, &[0, 1], &[1, 1]), "prediction of the small row");
    refused(check_predict(&f.nodes, &f.node_centers, &y, &[1, 1], &[0, 1]), "nearest leaf of the small row");
}

/// Right results are accepted, however different the columns are in size, and however close the rows: the errors allowed must not be too small either.
#[test]
fn right_results() {
    // with seed 42 one open problem among the first 50 takes 12 s; so the short run has another seed
    let n = rounds(3000);
    let mut r = Rng(if n == 3000 { 42 } else { 43 });
    let mut clear = [[0; 3]; 3];
    for round in 0..n {
        // for each column an offset and a spread
        let sizes: Vec<(f64, f64)> = (0..9).map(|_| ([0.0, 0.0, 1.0, 1e6, 1e12, 0.1][r.below(6)], 10f64.powi(-(r.below(16) as i32)))).collect();
        let lay = |x: &mut [f64], d: usize| x.iter_mut().enumerate().for_each(|(q, x)| *x = sizes[q % d].0 + sizes[q % d].1 * *x);
        let mut m = random_mini(&mut r, false);
        lay(&mut m.x, m.d);
        lay(&mut m.start, m.d);
        let f = m.run();
        clear[0][m.check(&f).unwrap_or_else(|e| panic!("round {round}: {e}\n{m:?}\n{f:?}")) as usize] += 1;
        let mut b = random_bi(&mut r, false);
        lay(&mut b.x, b.d);
        let f = b.run();
        clear[1][b.check(&f).unwrap_or_else(|e| panic!("round {round}: {e}\n{b:?}\n{f:?}")) as usize] += 1;
        let mut p = random_ball(&mut r, false);
        lay(&mut p.x, p.d);
        lay(&mut p.start, p.d);
        if let Ok(f) = p.run_with(&mut { GO }) {
            clear[2][p.check(&f).unwrap_or_else(|e| panic!("round {round}: {e}\n{p:?}\n{f:?}")) as usize] += 1;
        }
    }
    println!("{n} of each: {clear:?} clear, possible, open");
    assert!(clear.iter().all(|c| c[0] > n / 4 && c[2] < n / 20));
}

/// Centres that move by little beside the largest number have moved all the same: `Fixed` comes one iteration later.
#[test]
fn small_moves() {
    let b = Bi { x: vec![1.0, 0.0, 1.0, 1e-30, 2.0, 0.0], n: 3, d: 2, k: 2, w: None, draws: vec![0.0, 0.9], o: Default::default() };
    let good = b.run();
    assert_eq!((b.check(&good), good.splits[0].iterations), (Ok(Verdict::Clear), 2));
    let mut bad = good.clone();
    bad.splits[0].iterations = 1;
    refused(b.check(&bad), "bisecting: fixed too early");
    let p = Ball { x: vec![1.0, 0.0, 1.0, 1e-20], n: 2, d: 2, k: 1, w: None, start: vec![1.0, 0.0], o: Default::default() };
    let good = p.run();
    assert_eq!((p.check(&good).is_ok(), good.iterations), (true, 2));
    refused(p.check(&kmeans_variants::Spherical { iterations: 1, ..good }), "spherical: fixed too early");
}

/// Points near 1e-13 and a start centre at 1. In the second step the first centre moves by 5e-14, far more than the tolerance; so no stop there.
#[test]
fn a_small_tolerance() {
    let o = kmeans_variants::MiniBatchOptions { tol: 1e-3, reassignment_ratio: 0.0, max_no_improvement: None, ..Default::default() };
    let m = Mini { x: vec![0.0, 1e-13, 3e-13], n: 3, d: 1, k: 2, w: None, start: vec![0.0, 1.0], counts: None, rows: vec![0, 1, 2], ends: vec![1, 2, 3], picks: vec![], o };
    let good = m.run();
    assert_eq!((m.check(&good), good.steps), (Ok(Verdict::Clear), 3));
    let two = Mini { rows: vec![0, 1], ends: vec![1, 2], ..m.clone() }.run();
    refused(m.check(&kmeans_variants::MiniBatch { stop: kmeans_variants::MiniBatchStop::Tolerance, ..two }), "stopped too early");
}

/// The counts of RESULTS.md for what check/ lets through (SPEC.md, Section 6): `cargo test --test close -- --ignored --nocapture`.
#[test]
#[ignore = "prints counts, about half a minute"]
fn what_the_check_lets_through() {
    let at = |v: Result<Verdict, String>| v.map_or(3, |v| v as usize);
    let mut r = Rng(77);
    let mut c = [[0; 4]; 5];
    for _ in 0..4000 {
        let m = random_mini(&mut r, false);
        let f = m.run();
        let j = r.below(f.centers.len());
        if f.centers[j] != 0.0 {
            let mut centers = f.centers.clone();
            centers[j] *= 1.01;
            let fit = Mini { start: centers.clone(), rows: vec![], ends: vec![], picks: vec![], ..m.clone() }.run();
            c[0][at(m.check(&kmeans_variants::MiniBatch { centers, labels: fit.labels, inertia: fit.inertia, ..f.clone() }))] += 1;
        }
        let mut g = f;
        g.counts[r.below(m.k)] += 1.0;
        c[1][at(m.check(&g))] += 1;
        let b = random_bi(&mut r, false);
        let mut f = b.run();
        if let Some(s) = f.splits.first_mut().filter(|s| s.stop == kmeans_variants::Stop::Fixed && s.iterations < b.o.max_iter) {
            s.iterations += 1;
            c[2][at(b.check(&f))] += 1;
        }
    }
    for _ in 0..300 {
        let x: Vec<f64> = (0..24).map(|_| 1e6 + 1e-3 * r.unit()).collect();
        let mut m = mini(&x, &x[..4], &[]);
        m.draw(&mut r, &[7, 7, 7]);
        let f = m.run();
        c[3][at(m.check(&kmeans_variants::MiniBatch { smoothed: f.smoothed.map(|e| e * (1.0 + 1e-6)), ..f }))] += 1;
    }
    // whole units of the last place above 1e6; an open problem takes 1 to 2 s
    for _ in 0..12 {
        let n = 3 + r.below(6);
        let x = (0..n).map(|_| 1e6 + 2f64.powi(-33) * r.below(12) as f64).collect();
        let b = Bi { x, n, d: 1, k: 2, w: None, draws: vec![r.unit(), r.unit()], o: Default::default() };
        let mut f = b.run();
        if let Some(s) = f.splits.first_mut().filter(|s| s.stop == kmeans_variants::Stop::Fixed) {
            s.iterations += 1;
            c[4][at(b.check(&f))] += 1;
        }
    }
    for (name, c) in ["centre off by 1 %", "running weight 1 too large", "one iteration too many", "smoothed inertia off by 1e-6, near 1e6", "one iteration too many, near 1e6"].iter().zip(c) {
        println!("{name}: {c:?} clear, possible, open, refused");
    }
}
