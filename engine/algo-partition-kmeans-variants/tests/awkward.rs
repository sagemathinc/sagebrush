//! Random calls with awkward values, shapes and options: no panic, and what is returned has the right form and passes check/.
//! KMEANS_FUZZ sets the number of calls (default 10 000; 100 000 with KMEANS_FULL=1).
mod common;
use common::*;
use kmeans_variants::*;

const VALUES: [f64; 20] = [
    0.0, -0.0, 1.0, -1.0, 3.0, 0.1, 5e-324, -5e-324, 2.2250738585072014e-308, 1e-200, -1e-160, 1e-30, 1e15, 1e160, -1e200, f64::MAX, f64::MIN, f64::NAN, f64::INFINITY, f64::NEG_INFINITY,
];

#[test]
fn awkward() {
    let count = std::env::var("KMEANS_FUZZ").ok().and_then(|s| s.parse().ok()).unwrap_or(rounds(100_000));
    let mut r = Rng(77);
    let mut admitted = [0; 3];
    let mut verdicts = [0; 3];
    for round in 0..count {
        let some = [4, 17, 17, 20][r.below(4)]; // how much of the table: only the last calls get NaN and infinities
        let plain = r.below(3) == 0;
        let value = |r: &mut Rng| if plain { r.unit() * 4.0 - 2.0 } else { VALUES[r.below(some)] };
        let list = |r: &mut Rng, n: usize| (0..n).map(|_| value(r)).collect::<Vec<f64>>();
        let off = |r: &mut Rng, m: usize| if r.below(60) == 0 { m + 1 } else { m };
        let (n, d, k) = (r.below(9), [0, 1, 1, 2, 3, 8, 9, 65, 130][r.below(9)], r.below(6));
        let (m, l, q) = (off(&mut r, n * d), off(&mut r, k * d), off(&mut r, n));
        let (x, start) = (list(&mut r, m), list(&mut r, l));
        let weights = |r: &mut Rng, m: usize| (r.below(2) == 0).then(|| (0..m).map(|_| { let w = value(r); if r.below(50) == 0 { w } else { w.abs() } }).collect::<Vec<f64>>());
        let w = weights(&mut r, q);
        let counts = weights(&mut r, k);
        let o = MiniBatchOptions {
            tol: if r.below(3) == 0 { value(&mut r).abs() } else { 0.0 },
            max_no_improvement: [None, Some(0), Some(2)][r.below(3)],
            reassignment_ratio: [0.0, 0.01, 0.5, 1.0, 1.0, f64::NAN][r.below(if some == 20 { 6 } else { 5 })],
            weighted_steps: r.below(2) == 0,
        };
        let mut a = Mini { x, n, d, k, w, start, counts, rows: vec![], ends: vec![], picks: vec![], o };
        if n > 0 {
            let lengths: Vec<usize> = (0..r.below(5)).map(|_| 1 + r.below(6)).collect();
            a.draw(&mut r, &lengths);
        }
        for (list, bad) in [(&mut a.rows, [0, n as u32, u32::MAX]), (&mut a.picks, [0, 7, u32::MAX])] {
            if r.below(30) == 0 && !list.is_empty() {
                let i = r.below(list.len());
                list[i] = bad[r.below(3)];
            }
        }
        if r.below(30) == 0 && !a.ends.is_empty() {
            let i = r.below(a.ends.len());
            a.ends[i] = [0, 3, usize::MAX][r.below(3)];
        }
        if let Ok(f) = a.run_with(&mut { GO }) {
            admitted[0] += 1;
            assert!(f.inertia >= 0.0 && f.smoothed.is_none_or(|e| e >= 0.0), "{round}");
            if round % 4 == 0 {
                verdicts[a.check(&f).unwrap_or_else(|e| panic!("{round}: {e}\n{a:?}\n{f:?}")) as usize] += 1;
            }
        }
        let trials = r.below(4);
        let m = off(&mut r, 2 * k.saturating_sub(1) * trials);
        let draws = (0..m).map(|_| if r.below(60) == 0 { value(&mut r) } else { r.unit() }).collect();
        let o = BisectingOptions { split: [Largest::Inertia, Largest::Size][r.below(2)], trials, max_iter: [0, 1, 2, 30, 30, 30][r.below(6)], tol: a.o.tol, absolute_tol: r.below(2) == 0 };
        let b = Bi { x: a.x.clone(), n, d, k, w: a.w.clone(), draws, o };
        if let Ok(f) = b.run_with(&mut { GO }) {
            admitted[1] += 1;
            assert!(f.inertia >= 0.0 && f.sizes.iter().sum::<usize>() == n, "{round}");
            if round % 4 == 0 {
                verdicts[b.check(&f).unwrap_or_else(|e| panic!("{round}: {e}\n{b:?}\n{f:?}")) as usize] += 1;
            }
            let y = list(&mut r, 3 * d);
            if let Ok((down, near)) = f.tree.predict(&y, 3, &mut { GO }) {
                assert!(down.iter().chain(&near).all(|l| (*l as usize) < f.sizes.len()), "{round}");
            }
            assert_eq!(f.tree.predict(&b.x, n, &mut { GO }).unwrap().0, f.labels, "{round}");
        }
        let o = SphericalOptions { max_iter: [0, 1, 2, 30, 30, 30][r.below(6)], tol: a.o.tol };
        let c = Ball { x: a.x, n, d, k, w: a.w, start: a.start, o };
        if let Ok(f) = c.run_with(&mut { GO }) {
            admitted[2] += 1;
            if round % 4 == 0 {
                verdicts[c.check(&f).unwrap_or_else(|e| panic!("{round}: {e}\n{c:?}\n{f:?}")) as usize] += 1;
            }
        }
    }
    println!("{count} calls of each; admitted: {admitted:?}; of a quarter of them through check/: {verdicts:?} clear, possible, open");
    assert!(admitted.iter().all(|a| *a > count / 20));
}

/// Found by the test above, in 100 000 calls: 1 and 1e-200 beside -1e200. On the scale of check/ the square of their difference is 0; that is no exact tie.
#[test]
fn underflow_in_the_check_is_no_tie() {
    let x = vec![-1e200, 1e-200, 0.0, 1.0, 2.2250738585072014e-308];
    let p = Bi { x, n: 5, d: 1, k: 3, w: None, draws: vec![0.9406064638304217, 5e-324, 0.7811951641393885, 0.1714952539375485], o: BisectingOptions { split: Largest::Size, ..Default::default() } };
    let f = p.run();
    assert_eq!(f.labels, [2, 0, 0, 1, 0]);
    p.check(&f).unwrap();
}

/// Found by the test above, in 100 000 calls: a centre that moves by 5e-164. The square of that is 0, but the centre has moved: `Tolerance`, not `Fixed`.
#[test]
fn a_move_whose_square_underflows() {
    let o = SphericalOptions { max_iter: 2, tol: 5e-324 };
    let p = Ball { x: vec![-1e-160, 0.0, 5e-324], n: 1, d: 3, k: 1, w: None, start: vec![-1e200, 0.0, 0.0], o };
    let f = p.run();
    assert_eq!((f.stop, f.iterations, &f.centers[..]), (Stop::Tolerance, 1, &[-1.0, 0.0, 5e-324 / 1e-160][..]));
    p.check(&f).unwrap();
}

/// Found by the test above, in 100 000 calls: the mean of 5e-324, 0 and 0 beside -1e-160 is returned as 0, which is right to one subnormal unit;
/// in 600 000 calls: so is that of -5e-324 and 0 beside 1e-30.
#[test]
fn a_centre_rounded_to_nothing() {
    let p = Bi { x: vec![-1e-160, 5e-324, 0.0, 0.0], n: 4, d: 1, k: 2, w: None, draws: vec![0.3, 0.1], o: Default::default() };
    let f = p.run();
    assert_eq!((&f.labels[..], &f.centers[..]), (&[1, 0, 0, 0][..], &[0.0, -1e-160][..]));
    p.check(&f).unwrap();
    let p = Bi { x: vec![1e-30, -5e-324, 0.0], n: 3, draws: vec![0.5, 0.3], ..p };
    p.check(&p.run()).unwrap();
}

/// Found by the test above, in 1 200 000 calls: the centre is 2.8e91 beside 1.8e308, with a weight of 1.8e308. The inertia is beyond f64, but on the scale of check/
/// the square of that distance is 0.
#[test]
fn an_inertia_that_underflows_in_the_check() {
    let o = MiniBatchOptions { tol: 0.0, max_no_improvement: None, reassignment_ratio: 0.0, weighted_steps: true };
    let m = Mini { x: vec![f64::MAX, 0.0], n: 1, d: 2, k: 1, w: Some(vec![f64::MAX]), start: vec![f64::MAX, -1e200], counts: Some(vec![1e200]), rows: vec![0, 0], ends: vec![1, 2], picks: vec![], o };
    let f = m.run();
    assert!(f.inertia == f64::INFINITY && (f.centers[1] / -2.781342323134002e91 - 1.0).abs() < 1e-15);
    m.check(&f).unwrap();
}
