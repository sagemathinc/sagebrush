//! What must hold between results.
mod common;
use common::*;
use kmeans_variants::*;

fn close(a: &[f64], b: &[f64], t: f64) -> bool {
    a.len() == b.len() && a.iter().zip(b).all(|(a, b)| (a - b).abs() <= t)
}

/// One batch of all points from weight 0 is one step of Lloyd's iteration.
#[test]
fn one_batch_is_one_lloyd_step() {
    let mut r = Rng(21);
    for round in 0..rounds(2000) {
        let mut m = random_mini(&mut r, false);
        (m.counts, m.o.reassignment_ratio, m.o.weighted_steps) = (None, 0.0, true);
        (m.rows, m.ends, m.picks) = ((0..m.n as u32).collect(), vec![m.n], vec![]);
        let mut before = m.clone();
        (before.rows, before.ends) = (vec![], vec![]);
        let (before, after) = (before.run(), m.run());
        assert_eq!(before.centers, m.start);
        for j in 0..m.k {
            let mine: Vec<usize> = (0..m.n).filter(|i| before.labels[*i] == j as u32).collect();
            let w = |i: usize| m.w.as_ref().map_or(1.0, |w| w[i]);
            let total: f64 = mine.iter().map(|i| w(*i)).sum();
            assert!((after.counts[j] - total).abs() <= 1e-14 * total);
            for f in 0..m.d {
                let want = if total > 0.0 { mine.iter().map(|i| w(*i) * m.x[i * m.d + f]).sum::<f64>() / total } else { m.start[j * m.d + f] };
                assert!((after.centers[j * m.d + f] - want).abs() <= 1e-13 * want.abs().max(1.0), "{round}");
            }
        }
    }
}

/// Going on from a result with its weights is the same as one longer run (but for rounding); batches after the last step are not looked at.
#[test]
fn runs_can_be_continued() {
    let mut r = Rng(22);
    let mut seen = 0;
    for _ in 0..rounds(2000) {
        let mut m = random_mini(&mut r, false);
        (m.o.tol, m.o.max_no_improvement, m.o.reassignment_ratio, m.picks) = (0.0, None, 0.0, vec![]);
        if m.ends.len() < 2 {
            continue;
        }
        let whole = m.run();
        let cut = m.ends.len() / 2;
        let (mut a, mut b) = (m.clone(), m.clone());
        (a.rows, a.ends) = (m.rows[..m.ends[cut - 1]].to_vec(), m.ends[..cut].to_vec());
        let first = a.run();
        (b.rows, b.ends) = (m.rows[m.ends[cut - 1]..].to_vec(), m.ends[cut..].iter().map(|e| e - m.ends[cut - 1]).collect());
        (b.start, b.counts) = (first.centers, Some(first.counts));
        let second = b.run();
        if second.labels == whole.labels && close(&second.centers, &whole.centers, 1e-8) && close(&second.counts, &whole.counts, 1e-12) {
            seen += 1;
        } else {
            // only where a tie was turned by rounding
            assert_ne!(m.check(&whole).map(|v| v as u8 + b.check(&second).unwrap() as u8), Ok(0));
        }
        let stopped = Mini { o: MiniBatchOptions { max_no_improvement: Some(1), ..m.o }, ..m.clone() }.run();
        if stopped.steps < m.ends.len() {
            let mut short = m.clone();
            (short.rows, short.ends) = (m.rows[..m.ends[stopped.steps - 1]].to_vec(), m.ends[..stopped.steps].to_vec());
            assert_eq!(short.run().centers, stopped.centers);
        }
    }
    assert!(seen > rounds(1300), "{seen}");
}

/// So are the replacements, if the rows since the last test for light centres go along.
#[test]
fn replacements_go_on() {
    let go = |m: &Mini, since: usize| {
        let b = Batches { rows: &m.rows, ends: &m.ends, picks: &m.picks };
        mini_batch_from(&dense(&m.x, m.n, m.d), m.w.as_deref(), &m.start, m.counts.as_deref(), since, m.k, &b, &m.o, &mut { GO }).unwrap()
    };
    // scikit-learn 1.9.1's partial_fit has the centres 1.9047619 and 2 and the weights 21 and 21 after these 11 batches
    let o = MiniBatchOptions { reassignment_ratio: 0.1, max_no_improvement: None, ..Default::default() };
    let rows: Vec<u32> = [0, 1].into_iter().chain([2; 20]).collect();
    let m = Mini { x: vec![0.0, 10.0, 2.0], n: 3, d: 1, k: 2, w: None, start: vec![0.0, 10.0], counts: None, rows, ends: (1..=11).map(|t| 2 * t).collect(), picks: vec![0; 11], o };
    let whole = m.run();
    assert_eq!((&whole.counts[..], whole.replaced), (&[21.0, 21.0][..], 1));
    let (mut r, mut seen, mut some) = (Rng(24), 0, 0);
    for round in 0..rounds(2000) {
        let mut m = if round == 0 { m.clone() } else { random_mini(&mut r, false) };
        (m.o.tol, m.o.max_no_improvement) = (0.0, None);
        if m.ends.len() < 2 {
            continue;
        }
        let (whole, cut) = (m.run(), m.ends.len() / 2);
        let at = m.ends[cut - 1];
        let picks: usize = if m.o.reassignment_ratio > 0.0 { (0..cut).map(|t| picks_needed(m.k, m.ends[t] - if t > 0 { m.ends[t - 1] } else { 0 })).sum() } else { 0 };
        let (mut a, mut b) = (m.clone(), m.clone());
        (a.rows, a.ends, a.picks) = (m.rows[..at].to_vec(), m.ends[..cut].to_vec(), m.picks[..picks].to_vec());
        let first = go(&a, 0);
        (b.rows, b.ends, b.picks) = (m.rows[at..].to_vec(), m.ends[cut..].iter().map(|e| e - at).collect(), m.picks[picks..].to_vec());
        (b.start, b.counts) = (first.centers.clone(), Some(first.counts.clone()));
        let second = go(&b, first.since);
        assert!(second.since < 10 * m.k);
        // (else a tie was turned by rounding)
        seen += usize::from(second.since == whole.since && first.replaced + second.replaced == whole.replaced && close(&second.centers, &whole.centers, 1e-8) && close(&second.counts, &whole.counts, 1e-9));
        some += usize::from(second.replaced > 0 && first.since > 0);
        assert!(round > 0 || seen == 1);
    }
    assert!(seen > rounds(1300) && some > rounds(50), "{seen} {some}");
}

/// Worked by hand, as in check/tests/refuses.rs: weights, half a batch at most, the smallest weight kept, and the order of the picks.
#[test]
fn replacements() {
    let o = MiniBatchOptions { reassignment_ratio: 0.5, max_no_improvement: None, ..Default::default() };
    let x = vec![0.0, 1.0, 8.0, 9.0];
    let m = Mini { x, n: 4, d: 1, k: 4, w: None, start: vec![0.0, 50.0, 60.0, 70.0], counts: Some(vec![6.0, 1.0, 2.0, 1.0]), rows: vec![0, 1, 2, 3], ends: vec![4], picks: vec![3, 1], o };
    // no weight is 0 and 4 < 40 rows have passed: nothing is replaced
    assert_eq!(m.run().replaced, 0);
    // a weight 0: the bar is 5, three are lighter, half of 4 are replaced: weights 0 and 1; the smallest kept weight is 2
    let m = Mini { counts: Some(vec![6.0, 1.0, 2.0, 0.0]), ..m };
    let f = m.run();
    assert_eq!((f.replaced, &f.counts[..], &f.centers[1..]), (2, &[10.0, 2.0, 2.0, 2.0][..], &[9.0, 60.0, 1.0][..]));
    assert_eq!((picks_needed(4, 4), picks_needed(4, 1), picks_needed(1, 9)), (2, 0, 1));
}

/// After 10 k rows light centres are looked for even if none has weight 0.
#[test]
fn a_look_every_ten_k_rows() {
    let o = MiniBatchOptions { reassignment_ratio: 0.5, max_no_improvement: None, ..Default::default() };
    let run = |rows: usize| {
        let ends: Vec<usize> = (1..=rows / 2).map(|t| 2 * t).collect();
        let m = Mini { x: vec![0.0, 1.0], n: 2, d: 1, k: 2, w: None, start: vec![0.0, 9.0], counts: Some(vec![1.0, 1.0]), rows: (0..rows as u32).map(|i| i % 2).collect(), picks: vec![1; ends.len()], ends, o };
        m.run().replaced
    };
    assert_eq!((run(18), run(20), run(22)), (0, 1, 1));
}

/// Weights that are whole numbers are repeated points.
#[test]
fn weights_repeat_points() {
    let mut r = Rng(23);
    let mut same = [0; 2];
    for round in 0..rounds(3000) {
        let mut p = random_bi(&mut r, false);
        let mut b = random_ball(&mut r, false);
        (p.o.split, p.o.tol) = (Largest::Inertia, 0.0); // the size and the tolerance do not know weights
        let mut repeat = |x: &[f64], n: usize, d: usize| {
            let w: Vec<usize> = (0..n).map(|_| 1 + r.below(3)).collect();
            let from: Vec<usize> = w.iter().enumerate().flat_map(|(i, w)| vec![i; *w]).collect();
            (w.iter().map(|w| *w as f64).collect::<Vec<_>>(), from.iter().flat_map(|i| x[i * d..(i + 1) * d].to_vec()).collect::<Vec<_>>(), from)
        };
        let (w, x, from) = repeat(&p.x, p.n, p.d);
        p.w = Some(w);
        let a = p.run();
        let long = Bi { x, n: from.len(), w: None, ..p.clone() }.run();
        if from.iter().map(|i| a.labels[*i]).eq(long.labels.iter().copied()) && close(&a.centers, &long.centers, 1e-8) {
            same[0] += 1;
        } else {
            assert_ne!(p.check(&a), Ok(kmeans_variants_check::Verdict::Clear), "{round}");
        }
        let (w, x, from) = repeat(&b.x, b.n, b.d);
        b.w = Some(w);
        let a = b.run();
        let long = Ball { x, n: from.len(), w: None, ..b.clone() }.run();
        if from.iter().map(|i| a.labels[*i]).eq(long.labels.iter().copied()) && close(&a.centers, &long.centers, 1e-8) {
            same[1] += 1;
        } else {
            assert_ne!(b.check(&a), Ok(kmeans_variants_check::Verdict::Clear), "{round}");
        }
    }
    println!("same: {same:?} of {}", rounds(3000));
    assert!(same.iter().all(|s| *s > rounds(2800)));
}

/// Splitting never raises the inertia, and the tree says so node by node.
#[test]
fn splits_lower_the_inertia() {
    let mut r = Rng(24);
    for _ in 0..rounds(3000) {
        let p = random_bi(&mut r, false);
        let mut last = f64::INFINITY;
        for k in 1..=p.k {
            let q = Bi { k, draws: p.draws[..2 * p.o.trials * (k - 1)].to_vec(), ..p.clone() };
            let f = q.run();
            assert!(f.inertia <= last * (1.0 + 1e-12) + 1e-300, "{} after {last}", f.inertia);
            last = f.inertia;
        }
    }
}

/// The sum of the cosines never falls from one iteration to the next.
#[test]
fn objective_rises() {
    let mut r = Rng(25);
    for _ in 0..rounds(3000) {
        let mut p = random_ball(&mut r, false);
        p.o.tol = 0.0;
        let mut last = f64::NEG_INFINITY;
        for max_iter in 1..30 {
            p.o.max_iter = max_iter;
            let f = p.run();
            let weight = p.w.as_ref().map_or(p.n as f64, |w| w.iter().sum());
            assert!(f.objective >= last - 1e-13 * weight, "{} after {last}", f.objective);
            last = f.objective;
            if f.stop == Stop::Fixed {
                break;
            }
        }
    }
}

/// Rows that cancel leave the centre where it was.
#[test]
fn opposite_rows() {
    let p = Ball { x: vec![0.1, 0.3, -0.2, -0.6, 0.0, 1.0], n: 3, d: 2, k: 2, w: None, start: vec![1.0, 0.0, 0.0, 1.0], o: Default::default() };
    assert_eq!(p.run().labels, [1, 0, 1]);
    // both rows in one cluster
    let p = Ball { x: vec![0.3, 0.1, -0.3, -0.1], n: 2, d: 2, k: 1, start: vec![5.0, 0.0], ..p };
    let f = p.run();
    assert_eq!((f.centers, f.iterations, f.stop), (vec![1.0, 0.0], 1, Stop::Fixed));
    assert!(f.objective.abs() < 1e-15);
}

/// A power of two in the values or the weights changes no bit of the labels and centres, down to where numbers become subnormal and up to where squares overflow.
#[test]
fn magnitudes() {
    let mut r = Rng(26);
    for round in 0..rounds(1500) {
        for e in [-960, -700, -300, -101, 120, 401, 700, 1000] {
            let g = [-900, 0, 0, 800][r.below(4)];
            let mut m = random_mini(&mut r, false);
            if m.w.is_none() && g != 0 {
                m.w = Some(vec![1.0; m.n]);
            }
            let g = if m.o.weighted_steps { g } else { 0 }; // the unit of the counts is 1 otherwise
            let f = m.run();
            let n = Mini { x: power(&m.x, e), start: power(&m.start, e), w: m.w.as_ref().map(|w| power(w, g)), counts: m.counts.as_ref().map(|w| power(w, g)), ..m.clone() };
            let h = n.run();
            assert_eq!((&f.labels, power(&f.centers, e), power(&f.counts, g), f.steps, f.stop, f.replaced), (&h.labels, h.centers.clone(), h.counts.clone(), h.steps, h.stop, h.replaced), "{round} {e}");
            n.check(&h).unwrap();
            let mut p = random_bi(&mut r, false);
            if p.w.is_none() && g != 0 {
                p.w = Some(vec![1.0; p.n]);
            }
            p.o.absolute_tol = false; // absolute_tolerance() has the other one
            let f = p.run();
            let q = Bi { x: power(&p.x, e), w: p.w.as_ref().map(|w| power(w, g)), ..p.clone() };
            let h = q.run();
            assert_eq!((&f.labels, power(&f.centers, e), &f.splits, f.tree.nodes()), (&h.labels, h.centers.clone(), &h.splits, h.tree.nodes()), "{round} {e}");
            q.check(&h).unwrap();
            let y = r.matrix(2, 9, p.d);
            assert_eq!(f.tree.predict(&y, 9, &mut { GO }), h.tree.predict(&power(&y, e), 9, &mut { GO }));
            assert_eq!(h.tree.predict(&q.x, q.n, &mut { GO }).unwrap().0, h.labels);
            let b = random_ball(&mut r, false);
            let f = b.run();
            // rows of their own size each
            let x: Vec<f64> = b.x.chunks(b.d).enumerate().flat_map(|(i, row)| power(row, if i % 2 == 0 { e } else { -e / 2 })).collect();
            let c = Ball { x, start: power(&b.start, e), ..b.clone() };
            assert_eq!(f, c.run(), "{round} {e}");
        }
    }
}

/// Subnormal input, where scaling back rounds.
#[test]
fn subnormal() {
    let mut r = Rng(27);
    for round in 0..rounds(1500) {
        let e = -1060 - r.below(12) as i32;
        let m = random_mini(&mut r, false);
        let n = Mini { x: power(&m.x, e), start: power(&m.start, e), ..m };
        n.check(&n.run()).unwrap_or_else(|e| panic!("{round}: {e}\n{n:?} {:?}", n.run()));
        let p = random_bi(&mut r, false);
        let p = Bi { x: power(&p.x, e), ..p };
        let f = p.run();
        p.check(&f).unwrap_or_else(|e| panic!("{round}: {e}\n{p:?} {f:?}"));
        assert_eq!(f.tree.predict(&p.x, p.n, &mut { GO }).unwrap().0, f.labels);
        let b = random_ball(&mut r, false);
        let x = power(&b.x, e);
        if x.chunks(b.d).all(|r| r.iter().any(|x| *x != 0.0)) {
            let b = Ball { x, ..b };
            b.check(&b.run()).unwrap_or_else(|e| panic!("{round}: {e}\n{b:?} {:?}", b.run()));
        }
    }
}

/// Equal points give exactly that point, whatever their weights.
#[test]
fn equal_points() {
    let mut r = Rng(28);
    for _ in 0..rounds(2000) {
        let d = 1 + r.below(5);
        let (a, b): (Vec<f64>, Vec<f64>) = ((0..d).map(|_| r.unit()).collect(), (0..d).map(|_| r.unit() + 2.0).collect());
        let n = 4 + r.below(40);
        let x: Vec<f64> = (0..n).flat_map(|i| if i % 2 == 0 { a.clone() } else { b.clone() }).collect();
        let w: Vec<f64> = (0..n).map(|_| r.unit() + 0.01).collect();
        let f = bisecting(&dense(&x, n, d), Some(&w), 3.min(n), &[0.3, 0.6, 0.1, 0.9], &Default::default(), &mut { GO }).unwrap();
        // two different points: two leaves, though three were asked for
        assert_eq!((f.centers.len(), f.inertia, f.splits.len()), (2 * d, 0.0, 1));
        assert!(f.centers == [&a[..], &b].concat() || f.centers == [&b[..], &a].concat());
        let rows: Vec<u32> = (0..60).map(|_| r.below(n) as u32).collect();
        let start = [&a[..], &b].concat();
        let o = MiniBatchOptions { max_no_improvement: None, ..Default::default() };
        let f = mini_batch(&dense(&x, n, d), Some(&w), &start, Some(&[0.7, 0.1]), 2, &Batches { rows: &rows, ends: &[13, 40, 60], picks: &[0, 1, 0, 1, 0, 1] }, &MiniBatchOptions { reassignment_ratio: 0.0, ..o }, &mut { GO });
        assert_eq!(f, Err(Error::BadPick)); // no picks without replacement
        let f = mini_batch(&dense(&x, n, d), Some(&w), &start, Some(&[0.7, 0.1]), 2, &Batches { rows: &rows, ends: &[13, 40, 60], picks: &[] }, &MiniBatchOptions { reassignment_ratio: 0.0, ..o }, &mut { GO }).unwrap();
        assert_eq!((f.centers, f.inertia), (start, 0.0));
    }
}

/// D as SPEC.md, Section 2, writes it.
fn written(x: &[f64], c: &[f64], f: fn(f64, f64) -> f64) -> f64 {
    let mut total = 0.0;
    for (x, c) in x.chunks(64).zip(c.chunks(64)) {
        let mut s = [0f64; 8];
        for q in 0..x.len() {
            s[q % 8] += f(x[q], c[q]);
        }
        total += ((s[0] + s[1]) + (s[2] + s[3])) + ((s[4] + s[5]) + (s[6] + s[7]));
    }
    total
}

/// Two centres whose distances to a point agree but for rounding: the label and the inertia show the bits of D.
#[test]
fn the_written_distance() {
    let mut r = Rng(29);
    let mut seen = [0; 3];
    for round in 0..rounds(30_000) {
        let d = [1, 2, 3, 4, 5, 6, 7, 8, 9, 15, 16, 17, 63, 64, 65, 130][r.below(16)];
        let x: Vec<f64> = (0..d).map(|_| r.unit() - 0.5).collect();
        let v: Vec<f64> = (0..d).map(|_| r.unit() - 0.5).collect();
        let turn = 1 + r.below(d.max(2) - 1);
        let a: Vec<f64> = (0..d).map(|f| x[f] + v[f]).collect();
        let b: Vec<f64> = (0..d).map(|f| if d > 1 && round % 2 == 0 { x[f] + v[(f + turn) % d] } else { x[f] - v[f] }).collect();
        let square = |x: f64, c: f64| (x - c) * (x - c);
        let (p, q) = (written(&x, &a, square), written(&x, &b, square));
        let (label, least) = if q < p { (1, q) } else { (0, p) };
        seen[if q < p { 0 } else if q == p { 1 } else { 2 }] += 1;
        let start = [&a[..], &b].concat();
        let none = Batches { rows: &[], ends: &[], picks: &[] };
        let f = mini_batch(&dense(&[&x[..], &a].concat(), 2, d), None, &start, None, 2, &none, &Default::default(), &mut { GO }).unwrap();
        assert_eq!((f.labels, f.inertia), (vec![label, 0], least), "round {round} d {d}");
        // the same choice in a split: the point has a weight so small that the centres stay
        let f = bisecting(&dense(&[&a[..], &b, &x].concat(), 3, d), Some(&[1.0, 1.0, 1e-140]), 2, &[0.0, 0.9], &Default::default(), &mut { GO }).unwrap();
        assert_eq!((&f.labels[..], f.inertia), (&[0, 1, label][..], least * 1e-140), "round {round} d {d}");
    }
    println!("first centre farther, as far, nearer: {seen:?}");
    assert!(seen.iter().all(|s| *s > rounds(2000)));
}

/// Long input through check/.
#[test]
fn long() {
    let mut r = Rng(30);
    for (kind, d) in [(0, 1), (1, 3), (2, 5), (3, 7), (4, 9)] {
        let n = rounds(20_000);
        let x = r.matrix(kind, n, d);
        let w: Vec<f64> = (0..n).map(|_| 1.0 + r.below(3) as f64).collect();
        let k = 12;
        let o = MiniBatchOptions { tol: 0.0, max_no_improvement: Some(10), ..Default::default() };
        let mut m = Mini { n, d, k, w: Some(w.clone()), start: x[..k * d].to_vec(), counts: None, rows: vec![], ends: vec![], picks: vec![], o, x: x.clone() };
        m.draw(&mut r, &[1000; 30]);
        let a = m.check(&m.run()).unwrap();
        let draws = (0..2 * (k - 1)).map(|_| r.unit()).collect();
        let p = Bi { x: x.clone(), n, d, k, w: Some(w.clone()), draws, o: BisectingOptions { max_iter: 8, ..Default::default() } };
        let b = p.check(&p.run()).unwrap();
        let mut x = x;
        x.chunks_mut(d).filter(|r| r.iter().all(|x| *x == 0.0)).for_each(|r| r[0] = 1.0);
        let s = Ball { start: x[..k * d].to_vec(), x, n, d, k, w: Some(w), o: SphericalOptions { max_iter: 6, tol: 0.0 } };
        println!("kind {kind}: {a:?} {b:?} {:?}", s.check(&s.run()).unwrap());
    }
}

/// The variance in the stop rule, where the mean of the column cannot be represented: 2^53 and 2^53 + 2 have variance 1. The centre moves by 2.
#[test]
fn tolerance_far_from_zero() {
    let a = 2f64.powi(53);
    let run = |tol: f64| {
        let o = MiniBatchOptions { tol, max_no_improvement: None, reassignment_ratio: 0.0, weighted_steps: true };
        let m = Mini { x: vec![a, a + 2.0], n: 2, d: 1, k: 1, w: None, start: vec![a], counts: None, rows: vec![0, 1, 1, 1], ends: vec![1, 4], picks: vec![], o };
        let f = m.run();
        assert_eq!((&f.centers[..], m.check(&f).is_ok()), (&[a + 2.0][..], true));
        f.stop
    };
    assert_eq!((run(3.9), run(4.1)), (MiniBatchStop::Batches, MiniBatchStop::Tolerance));
}

/// The bound itself instead of a part of the variance, in the caller's scale. Points 0 1 10 12 from 0 and 1: the centres move by 0 and 6 2/3, then by 1/2 and 3 1/3.
#[test]
fn absolute_tolerance() {
    for e in [0, 450, -450] {
        let run = |tol: f64, absolute_tol| {
            let o = BisectingOptions { tol: if absolute_tol { tol * 2f64.powi(2 * e) } else { tol }, absolute_tol, ..Default::default() };
            let p = Bi { x: power(&[0.0, 1.0, 10.0, 12.0], e), n: 4, d: 1, k: 2, w: None, draws: vec![0.0, 0.0], o };
            let f = p.run();
            assert_eq!(p.check(&f), Ok(kmeans_variants_check::Verdict::Clear));
            (f.splits[0].iterations, f.splits[0].stop)
        };
        // 44.4, 11.4, 0; the variance is 28.1875
        assert_eq!((run(45.0, true), run(12.0, true), run(11.0, true)), ((1, Stop::Tolerance), (2, Stop::Tolerance), (3, Stop::Fixed)));
        assert_eq!((run(1.6, false), run(0.42, false), run(0.40, false)), ((1, Stop::Tolerance), (2, Stop::Tolerance), (3, Stop::Fixed)));
    }
}

/// Both means are rounded to the same point, so that one cluster would be left without weight: 1.5 and one unit more or less in two of five
/// coordinates, and two light rows to start from, a unit less and a unit more in each.
#[test]
fn means_rounded_together() {
    let unit = f64::EPSILON;
    let mut x = [vec![1.5 - unit; 5], vec![1.5 + unit; 5]].concat();
    for i in 0..5 {
        for j in 0..i {
            for t in [unit, -unit] {
                x.extend((0..5).map(|f| if f == i || f == j { 1.5 + t } else { 1.5 }));
            }
        }
    }
    let w = (0..22).map(|i| if i < 2 { 1e-6 } else { 1.0 }).collect();
    let p = Bi { x, n: 22, d: 5, k: 2, w: Some(w), draws: vec![0.0, 0.0], o: Default::default() };
    let f = p.run();
    assert_eq!((f.splits[0], &f.sizes[..]), (Split { leaf: 0, trial: 0, start: [0, 1], iterations: 1, stop: Stop::Rounding }, &[11, 11][..]));
    p.check(&f).unwrap();
    let mut b = bi_result(&f);
    b.cuts[0].why = kmeans_variants_check::Why::MaxIter;
    let q = kmeans_variants_check::Cuts { k: 2, draws: &p.draws, trials: 1, max_iter: 300, tol: 0.0, absolute: false, by_size: false };
    assert!(kmeans_variants_check::check_bisecting(&p.problem(), &q, &b).is_err());
}

/// Directions 1e-9 apart have the same cosine in f64, but not the same distance.
#[test]
fn nearly_parallel() {
    let t = 1e-9;
    let p = Ball { x: vec![1.0, 0.0, 1.0, t, 2.0, 2.2 * t], n: 3, d: 2, k: 2, w: None, start: vec![1.0, 0.0, 1.0, t], o: Default::default() };
    let f = p.run();
    assert_eq!((&f.labels[..], f.stop), (&[0, 1, 1][..], Stop::Fixed));
    assert!(close(&f.centers, &[1.0, 0.0, 1.0, 1.05 * t], 1e-24));
}

/// A row at right angles to every centre goes to the first one, in whatever order its squares would be added.
#[test]
fn orthogonal_rows() {
    let mut r = Rng(31);
    for _ in 0..200 {
        let d = 6 + r.below(12);
        let mut x: Vec<f64> = (0..d).map(|_| r.unit()).collect();
        let (a, b) = (r.below(d), r.below(d));
        (x[a], x[b]) = (0.0, 0.0);
        let mut start = vec![0.0; 2 * d];
        (start[a], start[d + b]) = (1.0, 1.0);
        let x = [&x[..], &x].concat();
        let p = Ball { x, n: 2, d, k: 2, w: None, start, o: SphericalOptions { max_iter: 1, tol: 0.0 } };
        assert_eq!(p.run().labels, [0, 0]);
    }
}

/// The labels of a row do not depend on the other rows of the call: with one huge row on the scale of all, the distances of the others would underflow.
#[test]
fn predictions_row_by_row() {
    let x = vec![0.0, 1.0, 10.0, 11.0, 20.0, 21.0];
    let p = Bi { x: x.clone(), n: 6, d: 1, k: 3, w: None, draws: vec![0.0, 0.9, 0.0, 0.9], o: Default::default() };
    // 2^-400 to 2^500: the fit has a scale of its own at both ends, and then the ordinary rows of 1 are the huge ones
    for e in [0, -400, 500] {
        let tree = Bi { x: power(&x, e), ..p.clone() }.run().tree;
        for huge in [1e100, 1e160, 1e163, 1e170, 1e200, f64::MAX, -f64::MAX] {
            for at in [0, 3, 6] {
                let mut y = power(&x, e);
                y.insert(at, huge);
                let (mut down, mut near) = tree.predict(&y, 7, &mut { GO }).unwrap();
                let alone = tree.predict(&[huge], 1, &mut { GO }).unwrap();
                assert_eq!((down.remove(at), near.remove(at)), (alone.0[0], alone.1[0]));
                assert_eq!((&down[..], &near[..]), (&[0, 0, 1, 2, 2, 2][..], &[0, 0, 1, 1, 2, 2][..]), "{huge:?} at {at}, 2^{e}");
            }
        }
    }
    let mut r = Rng(32);
    let mut other = 0;
    for _ in 0..rounds(3000) {
        let mut p = random_bi(&mut r, false);
        p.x = power(&p.x, [0, 0, -700, -300, 450, 900][r.below(6)]);
        let tree = p.run().tree;
        // rows of the size of the fit, and of any size
        let y: Vec<f64> = (0..12).flat_map(|_| { let e = if r.below(3) == 0 { r.below(2000) as i32 - 1000 } else { 0 }; let i = r.below(p.n); power(&p.x[i * p.d..(i + 1) * p.d], e) }).map(|x| x.clamp(-f64::MAX, f64::MAX)).collect();
        let (down, near) = tree.predict(&y, 12, &mut { GO }).unwrap();
        for (i, row) in y.chunks(p.d).enumerate() {
            assert_eq!(tree.predict(row, 1, &mut { GO }), Ok((vec![down[i]], vec![near[i]])));
        }
        other += usize::from(down.iter().any(|l| *l != down[0]));
    }
    assert!(other > rounds(1000), "{other}");
}

/// One huge number leaves the small ones what they are, as far as SPEC.md, Section 2, says.
#[test]
fn wide_ranges() {
    let none = MiniBatchOptions { reassignment_ratio: 0.0, max_no_improvement: None, ..Default::default() };
    // no batches: the start comes back
    let m = Mini { x: vec![1e200, 1e-200], n: 1, d: 2, k: 1, w: None, start: vec![1e200, 1e-200], counts: None, rows: vec![], ends: vec![], picks: vec![], o: none };
    let f = m.run();
    assert_eq!((f.centers, f.inertia), (vec![1e200, 1e-200], 0.0));
    // a far start centre that gets nothing
    let m = Mini { x: vec![1e-100, 2e-100, 3e-100], n: 3, d: 1, k: 2, start: vec![2e-100, 1e300], rows: vec![0, 1, 2], ends: vec![3], ..m };
    let f = m.run();
    assert_eq!((&f.centers[..], &f.labels[..], &f.counts[..]), (&[2e-100, 1e300][..], &[0, 0, 0][..], &[3.0, 0.0][..]));
    // equal points
    let p = Bi { x: vec![1e200, 1e-200, 1e200, 1e-200], n: 2, d: 2, k: 1, w: None, draws: vec![], o: Default::default() };
    assert_eq!(p.run().centers, [1e200, 1e-200]);
    // the same points before and after 2^400
    let x = [2f64.powi(390), 0.0, 2f64.powi(390), 2f64.powi(-300)];
    for e in [0, 20, 600] {
        let f = Bi { x: power(&x, e), k: 2, draws: vec![0.1, 0.1], ..p.clone() }.run();
        assert_eq!((&f.labels[..], &f.centers), (&[0, 1][..], &power(&x, e)), "{e}");
    }
    // ordinary points beside a huge one
    for huge in [1e170, 1e280] {
        let x = vec![0.0, 1.0, 10.0, 11.0, 20.0, 21.0, huge];
        let f = Mini { x: x.clone(), n: 7, k: 4, start: vec![0.0, 10.0, 20.0, huge], rows: (0..7).collect(), ends: vec![7], ..m.clone() }.run();
        assert_eq!((&f.labels[..], &f.centers[..]), (&[0, 0, 1, 1, 2, 2, 3][..], &[0.5, 10.5, 20.5, huge][..]));
        let f = Bi { x, n: 7, d: 1, k: 4, draws: vec![0.0, 0.9, 0.0, 0.9, 0.0, 0.9], ..p.clone() }.run();
        assert_eq!((&f.labels[..], &f.centers[..]), (&[0, 0, 1, 2, 2, 2, 3][..], &[0.5, 10.0, 52.0 / 3.0, huge][..]));
    }
    // a distance of two numbers of 2^1023 on either side of 0, in 200 columns, and a sum of such squares
    let x = [vec![f64::MAX; 200], vec![-f64::MAX; 200], vec![f64::MAX; 200]].concat();
    let f = Bi { x: x.clone(), n: 3, d: 200, k: 2, draws: vec![0.0, 0.0], ..p }.run();
    assert_eq!((&f.labels[..], &f.sizes[..], f.inertia), (&[0, 1, 0][..], &[2, 1][..], 0.0));
}

/// Points that are all equal have V = 0: with `tol` > 0 a mini-batch run stops at its second step.
#[test]
fn no_variance() {
    let m = Mini { x: vec![2.0; 8], n: 8, d: 1, k: 1, w: None, start: vec![2.0], counts: None, rows: (0..8).collect(), ends: vec![2, 4, 6, 8], picks: vec![], o: MiniBatchOptions { tol: 1e-3, reassignment_ratio: 0.0, max_no_improvement: None, weighted_steps: true } };
    let f = m.run();
    assert_eq!((f.steps, f.stop, f.centers, f.counts), (2, MiniBatchStop::Tolerance, vec![2.0], vec![4.0]));
}

/// A draw is compared with the rounded product: u is just below 1/3, but 3 u is rounded to 1, which the first weight does not exceed.
#[test]
fn draws_on_the_boundary() {
    let start = |u: f64| Bi { x: vec![0.0, 5.0], n: 2, d: 1, k: 2, w: Some(vec![1.0, 2.0]), draws: vec![u, 0.0], o: Default::default() }.run().splits[0].start;
    assert_eq!((start(0.333333333333333), start(0.3333333333333333)), ([0, 1], [1, 0]));
}

/// Whether a leaf can be split is asked of each point and the first one only: -e and e differ from each other, but not from 0 (their squares underflow).
#[test]
fn points_that_differ_from_the_first() {
    let e = 0.9 * 2f64.powi(-538);
    let run = |x: Vec<f64>| Bi { x, n: 4, d: 1, k: 3, w: None, draws: vec![0.0; 4], o: Default::default() }.run().sizes;
    assert_eq!((run(vec![1.0, 0.0, e, -e]), run(vec![1.0, e, 0.0, -e])), (vec![1, 3], vec![1, 2, 1]));
    // a row of weight 0 is not that first point: here it is e, which differs from -e
    let f = Bi { x: vec![1.0, 0.0, e, -e], n: 4, d: 1, k: 3, w: Some(vec![1.0, 0.0, 1.0, 1.0]), draws: vec![0.0; 4], o: Default::default() }.run();
    assert_eq!((&f.labels[..], &f.sizes[..], f.splits[1].start), (&[0, 1, 1, 2][..], &[1, 2, 1][..], [2, 3]));
}

/// The weight of a row that is alone in its cluster is no matter of the others: with 2^496 for 1 no bit of them changes, though their distances are near
/// 2^-300 (and in the spherical form their sums nearly cancel), so that the products would underflow beside such a weight.
#[test]
fn a_heavy_row_elsewhere() {
    let mut r = Rng(33);
    let heavy = 2f64.powi(496);
    let far = 2f64.powi(40);
    let weights = |r: &mut Rng, n: usize| (0..n).map(|i| if i == 0 { 1.0 } else { 0.1 + r.unit() }).collect::<Vec<f64>>();
    let other = |w: &Vec<f64>| Some([&[heavy], &w[1..]].concat());
    let mut seen = [0; 3];
    for round in 0..rounds(6000) {
        // row 0 is the far one, and centre 0 its own
        let mut m = random_mini(&mut r, false);
        (m.x, m.start) = (power(&m.x, -300), power(&m.start, -300));
        m.x[..m.d].fill(far);
        m.start.iter_mut().for_each(|x| if *x > 1.0 { *x = 0.0 });
        m.start[..m.d].fill(far);
        (m.o.reassignment_ratio, m.o.weighted_steps, m.o.tol, m.picks, m.counts) = (0.0, true, 0.0, vec![], None);
        m.rows.iter_mut().filter(|i| **i == 0 && m.n > 1).for_each(|i| *i = 1);
        let w = weights(&mut r, m.n);
        m.w = Some(w.clone());
        if m.k > 1 {
            let f = m.run();
            assert_eq!(f, Mini { w: other(&w), ..m.clone() }.run(), "{round}");
            seen[0] += usize::from(f.inertia > 0.0 && f.smoothed.is_some_and(|e| e > 0.0));
        }
        // the first draw 0 takes row 0, and all others go to the other side
        let mut p = random_bi(&mut r, false);
        p.x = power(&p.x, -300);
        p.x[..p.d].fill(far);
        p.draws.iter_mut().take(2 * p.o.trials).step_by(2).for_each(|u| *u = 0.0);
        let w = weights(&mut r, p.n);
        p.w = Some(w.clone());
        if p.k > 1 {
            let (f, g) = (p.run(), Bi { w: other(&w), ..p.clone() }.run());
            // the centre of the root is the only one that knows both sides
            assert_eq!((&f.labels, &f.centers, &f.inertias, f.inertia, &f.splits, f.tree.nodes()), (&g.labels, &g.centers, &g.inertias, g.inertia, &g.splits, g.tree.nodes()), "{round}");
            seen[1] += usize::from(f.splits.len() > 1 && f.inertia > 0.0);
        }
        // three pairs of rows, the second the first one turned round but for 2^-37 to 2^-44; row 0 on an axis of its own
        let d = 4;
        let mut x = vec![0.0, 0.0, 0.0, 1.0];
        for _ in 0..3 {
            let v: Vec<f64> = (0..3).map(|_| r.below(5) as f64 - 2.0).collect();
            let t = 2f64.powi(-37 - r.below(8) as i32);
            x.extend([v[0] + 0.5, v[1], 0.0, 0.0]);
            x.extend([-v[0] - 0.5, t * v[2] - v[1], t, 0.0]);
        }
        // all these rows are at right angles to the first centre or a little nearer, so they start there
        let start = vec![0.0, 0.0, 1.0, 0.0, 0.0, 0.0, -1.0, 0.0, 0.0, 0.0, 0.0, 1.0];
        let w: Vec<f64> = (0..7usize).map(|i| if i == 0 { 1.0 } else { ((i + 1) / 2) as f64 }).collect();
        for max_iter in 1..5 {
            let b = Ball { x: x.clone(), n: 7, d, k: 3, w: Some(w.clone()), start: start.clone(), o: SphericalOptions { max_iter, tol: 0.0 } };
            let (f, g) = (b.run(), Ball { w: other(&w), ..b }.run());
            if f.labels[1..].contains(&2) {
                break; // no longer alone
            }
            assert_eq!((&f.labels, &f.centers, f.iterations, f.stop), (&g.labels, &g.centers, g.iterations, g.stop), "{round}");
            seen[2] += 1;
        }
    }
    println!("{seen:?}");
    assert!(seen.iter().all(|s| *s > rounds(2000)), "{seen:?}");
}
