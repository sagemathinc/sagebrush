//! Fixed values for every public function, every output field and every option. The numbers in common/fixed_values.rs were computed by check/fixed.py, in exact
//! fractions (spherical: 60 digits), and rounded once.
mod common;
use common::*;
use kmeans_variants::*;

struct Want { centers: Vec<f64>, counts: Vec<f64>, labels: Vec<u32>, inertia: f64, steps: usize, stop: MiniBatchStop, smoothed: Option<f64>, replaced: u64 }
struct Cut { labels: Vec<u32>, centers: Vec<f64>, inertias: Vec<f64>, sizes: Vec<usize>, inertia: f64, splits: Vec<Split>, nodes: Vec<Node>, node_centers: Vec<f64> }
struct Turned { labels: Vec<u32>, centers: Vec<f64>, objective: f64, iterations: u32, stop: Stop }

#[rustfmt::skip]
#[path = "common/fixed_values.rs"]
mod values;

/// Within `t` units of 2^-52, relative to the larger of 1 and the value: the entries are at most 30.
fn near(got: &[f64], want: &[f64], t: f64, what: &str) {
    assert_eq!(got.len(), want.len(), "{what}");
    for (a, b) in got.iter().zip(want) {
        assert!((a - b).abs() <= t * f64::EPSILON * b.abs().max(1.0), "{what}: {a:?}, not {b:?}");
    }
}

#[test]
fn mini_batches() {
    let (mut stops, mut replaced) = ([0; 3], 0);
    for (q, (m, want)) in values::mini_cases().into_iter().enumerate() {
        let f = m.run();
        assert_eq!((&f.labels, f.steps, f.stop, f.replaced), (&want.labels, want.steps, want.stop, want.replaced), "case {q}");
        near(&f.centers, &want.centers, 2.0, "centres");
        near(&f.counts, &want.counts, 0.0, "weights");
        near(&[f.inertia], &[want.inertia], 16.0, "inertia");
        assert_eq!(f.smoothed.is_some(), want.smoothed.is_some());
        near(&f.smoothed.map_or(vec![], |e| vec![e]), &want.smoothed.map_or(vec![], |e| vec![e]), 32.0, "smoothed inertia");
        stops[f.stop as usize] += 1;
        replaced += f.replaced;
    }
    assert!(stops.iter().all(|s| *s > 0) && replaced > 3, "{stops:?} {replaced}");
    assert_eq!([(3, 8), (9, 8), (2, 1), (1, 3)].map(|(k, b)| picks_needed(k, b)), [3, 4, 0, 1]);
    assert_eq!(MiniBatchOptions::default(), MiniBatchOptions { tol: 0.0, max_no_improvement: Some(10), reassignment_ratio: 0.01, weighted_steps: true });
}

#[test]
fn bisections() {
    let (mut stops, mut later, mut apart) = ([0; 4], 0, 0);
    for (q, (b, want, y, down, nearest)) in values::bi_cases().into_iter().enumerate() {
        let f = b.run();
        assert_eq!((&f.labels, &f.sizes, &f.splits), (&want.labels, &want.sizes, &want.splits), "case {q}");
        near(&f.centers, &want.centers, 2.0, "centres");
        near(&f.inertias, &want.inertias, 16.0, "inertias");
        near(&[f.inertia], &[want.inertia], 16.0, "inertia");
        assert_eq!((f.tree.nodes(), f.tree.leaves(), f.tree.columns()), (&want.nodes[..], want.sizes.len(), b.d));
        let centers: Vec<f64> = (0..want.nodes.len()).flat_map(|v| f.tree.center(v).unwrap()).collect();
        near(&centers, &want.node_centers, 2.0, "centres of the nodes");
        assert_eq!(f.tree.center(want.nodes.len()), None);
        apart += usize::from(down != nearest);
        assert_eq!(f.tree.predict(&y, 12, &mut { GO }), Ok((down, nearest)), "case {q}");
        f.splits.iter().for_each(|s| { stops[s.stop as usize] += 1; later += usize::from(s.trial > 0) });
    }
    assert!(stops[..3].iter().all(|s| *s > 0) && later > 0 && apart > 0, "{stops:?} {later} {apart}");
    assert_eq!(BisectingOptions::default(), BisectingOptions { split: Largest::Inertia, trials: 1, max_iter: 300, tol: 0.0, absolute_tol: false });
}

#[test]
fn directions() {
    let mut stops = [0; 4];
    for (q, (b, want)) in values::ball_cases().into_iter().enumerate() {
        let f = b.run();
        assert_eq!((&f.labels, f.iterations, f.stop), (&want.labels, want.iterations, want.stop), "case {q}");
        near(&f.centers, &want.centers, 4.0, "centres");
        near(&[f.objective], &[want.objective], 8.0, "objective");
        stops[f.stop as usize] += 1;
    }
    assert!(stops[..3].iter().all(|s| *s > 0), "{stops:?}");
    assert_eq!(SphericalOptions::default(), SphericalOptions { max_iter: 300, tol: 0.0 });
}

/// The factor 1 - 1e-6 between trials. Points 0, 1 - e, 2, all weights 1: {0 1-e} {2} has (1-e)^2/2 and {0} {1-e 2} has (1+e)^2/2, a part of about 4e more.
#[test]
fn trials_must_be_clearly_better() {
    for (e, trial) in [(2.4e-7, 0), (2.6e-7, 1)] {
        // the first trial starts from 0 and 1 - e, the second from 0 and 2
        let b = Bi { x: vec![0.0, 1.0 - e, 2.0], n: 3, d: 1, k: 2, w: None, draws: vec![0.0, 0.0, 0.0, 0.9], o: BisectingOptions { trials: 2, ..Default::default() } };
        let f = b.run();
        assert_eq!((f.splits[0].trial, &f.labels[..]), (trial, if trial == 0 { &[0, 1, 1][..] } else { &[0, 0, 1] }), "{e}");
    }
}

/// Weighted counts, weights and a shift far from 1 at once, where the powers of two taken out show in every field.
#[test]
fn far_scales() {
    let (m, want) = values::mini_cases().swap_remove(1);
    for (e, g) in [(500, 40), (-300, -60)] {
        let n = Mini { x: power(&m.x, e), start: power(&m.start, e), w: m.w.as_ref().map(|w| power(w, g)), counts: m.counts.as_ref().map(|w| power(w, g)), ..m.clone() };
        let f = n.run();
        near(&power(&f.centers, -e), &want.centers, 2.0, "centres");
        near(&power(&f.counts, -g), &want.counts, 0.0, "weights");
        if e < 0 {
            near(&power(&[f.inertia, f.smoothed.unwrap()], -2 * e - g), &[want.inertia, want.smoothed.unwrap()], 32.0, "inertias");
        } else {
            assert_eq!(f.inertia, f64::INFINITY);
        }
    }
    let (b, want, ..) = values::bi_cases().swap_remove(1);
    let f = Bi { x: power(&b.x, -300), w: b.w.as_ref().map(|w| power(w, 70)), ..b }.run();
    near(&power(&f.centers, 300), &want.centers, 2.0, "centres");
    near(&power(&[&f.inertias[..], &[f.inertia]].concat(), 530), &[&want.inertias[..], &[want.inertia]].concat(), 16.0, "inertias");
    let (b, want) = values::ball_cases().swap_remove(1);
    let f = Ball { w: b.w.as_ref().map(|w| power(w, 70)), ..b }.run();
    near(&power(&[f.objective], -70), &[want.objective], 8.0, "objective");
}

/// Weights 2^500 apart: products of a small weight and a small square, or a small coordinate, must not vanish, and neither may the square of a short sum of
/// directions. The expected values are printed by check/far_weights.py, from fractions (spherical: 60 digits).
#[test]
fn weights_far_apart() {
    let (h, one) = (2f64.powi(500), 1.0);
    let rel = |a: f64, b: f64| assert!((a - b).abs() <= 1e-14 * b, "{a:?}, not {b:?}");
    // a sum of directions of length 2^-38 (and 2^-40) beside weights 1 is a direction
    let e = 2f64.powi(-39);
    let p = Ball { x: vec![1.0, e, 0.0, -1.0, e, 0.0, 0.0, -1.0, 0.0, 0.0, -0.2, 1.0], n: 4, d: 3, k: 2, w: Some(vec![one, one, h, 0.0]), start: vec![0.0, 1.0, 1.0, 0.0, -1.0, 0.0], o: Default::default() };
    let f = p.run();
    assert_eq!((&f.labels[..], &f.centers[..], f.iterations, f.stop), (&[0, 0, 1, 1][..], &[0.0, 1.0, 0.0, 0.0, -1.0, 0.0][..], 2, Stop::Fixed));
    rel(f.objective, 3.273390607896142e150);
    let e = 2f64.powi(-40);
    for (small, great) in [(2f64.powi(-500), 1.0), (1.0, h), (1.0, 1.0)] {
        let q = Ball { x: vec![1.0, 0.0, 0.0, -1.0, e, 0.0, 0.0, -1.0, 0.0], n: 3, w: Some(vec![small, small, great]), start: vec![0.0, 0.8, 0.6, 0.0, -1.0, 0.0], ..p.clone() };
        let f = q.run();
        // exactly, the first entry is 2^-41; but -1/sqrt(1 + e^2) is -1 in f64, and nothing is left of it in the sum
        assert_eq!((&f.labels[..], &f.centers[..], f.iterations, f.stop), (&[0, 0, 1][..], &[0.0, 1.0, 0.0, 0.0, -1.0, 0.0][..], 2, Stop::Fixed));
        assert_eq!(q.check(&f).map(|_| ()), Ok(()));
    }

    // which leaf is split, and the inertias
    let q = 2f64.powi(-290);
    let p = Bi { x: vec![0.0, 0.0, q, 0.0, 0.0, 1.0, 2.0 * q, 1.0, 0.0, 5.0], n: 5, d: 2, k: 4, w: Some(vec![one, one, one, one, h]), draws: vec![0.0, 0.99, 0.0, 0.9, 0.0, 0.5], o: Default::default() };
    let f = Bi { k: 3, draws: p.draws[..4].to_vec(), ..p.clone() }.run();
    rel(f.inertias[0], 1.263492066235061e-175);
    rel(f.inertias[1], 5.053968264940244e-175);
    rel(f.inertia, 6.317460331175305e-175);
    let f = p.run();
    assert_eq!((&f.labels[..], f.splits[2].leaf, p.check(&f).map(|_| ())), (&[0, 0, 1, 2, 3][..], 1, Ok(())));
    rel(f.inertia, 1.263492066235061e-175);
    let s = 2f64.powi(-300);
    let f = Bi { x: vec![0.0, 0.0, 0.0, s, 1.0, 0.0, 1.0, 8.0 * s, 0.0, 10.0], draws: vec![0.999999, 0.0, 0.0, 0.99, 0.0, 0.9], ..p.clone() }.run();
    assert_eq!((&f.labels[..], f.splits[2].leaf), (&[1, 1, 2, 3, 0][..], 2));
    rel(f.inertia, 1.204959932551442e-181);
    // which trial is kept
    let f = Bi { x: vec![0.0, q, 8.0 * q, 9.0 * q, 1.0], d: 1, k: 3, draws: vec![0.0, 0.99, 0.0, 0.99, 0.0, 0.0, 0.0, 0.99], o: BisectingOptions { trials: 2, max_iter: 1, ..Default::default() }, ..p.clone() }.run();
    assert_eq!((&f.labels[..], f.splits[1].trial), (&[0, 0, 1, 1, 2][..], 1));
    rel(f.inertia, 2.526984132470122e-175);

    // mini-batch: the inertia, the smoothed inertia and the stop rule on it, and a mean
    let o = MiniBatchOptions { reassignment_ratio: 0.0, max_no_improvement: Some(1), ..Default::default() };
    let m = Mini { x: vec![0.0, q, 1.0], n: 3, d: 1, k: 2, w: Some(vec![h, one, h]), start: vec![0.0, 1.0], counts: None, rows: vec![], ends: vec![], picks: vec![], o };
    rel(m.run().inertia, 2.526984132470122e-175);
    rel(Mini { x: vec![0.0, s, 3.0 * s, 1.0], n: 4, w: Some(vec![one, one, one, h]), ..m.clone() }.run().inertia, 2.409919865102884e-180);
    let g = Mini { x: vec![0.0, q, 8.0 * q, 1.0], n: 4, w: Some(vec![h, one, one, h]), rows: vec![1, 2, 1, 1], ends: vec![1, 2, 3, 4], ..m.clone() };
    let f = g.run();
    assert_eq!((f.steps, f.stop, &f.counts[..], g.check(&f).map(|_| ())), (4, MiniBatchStop::Batches, &[4.0, 0.0][..], Ok(())));
    rel(f.smoothed.unwrap(), 5.75085433347256e-174);
    rel(f.inertia, 6.255553382432272e-24);
    let t = 2f64.powi(-600);
    let c = Mini { x: vec![5.0, t, 9.0, 1.0], n: 2, d: 2, w: Some(vec![2f64.powi(-480), one]), start: vec![5.0, 0.0, 9.0, 1.0], rows: vec![0, 1], ends: vec![2], ..m.clone() };
    assert_eq!(c.run().centers, [5.0, t, 9.0, 1.0]);
    // no weights, but a start centre 2^500 times heavier than each row
    let c = Mini { x: vec![5.0, t, 5.0, t], w: None, start: vec![5.0, 0.0, 9.0, 1.0], counts: Some(vec![0.0, h]), rows: vec![0, 1], ends: vec![2], ..c };
    let f = c.run();
    assert_eq!((&f.centers[..], &f.counts[..]), (&[5.0, t, 9.0, 1.0][..], &[2.0, h][..]));
    assert_eq!(c.check(&f).map(|_| ()), Ok(()));
}

/// Values of 2^300 and 2^400, where the sums of w D leave no room for the whole range of the weights: nothing overflows, and as much as SPEC.md, Section 2,
/// says is kept. By hand: 2 rows a = 1.5 2^400 from their mean, of weight 2^-400, give 4.5 2^400; 0, s and 3 s around 0 with weight 1 give 10 s^2.
#[test]
fn large_values_and_weights_far_apart() {
    let a = 1.5 * 2f64.powi(400);
    let w = 2f64.powi(-400);
    let p = Bi { x: vec![a, -a], n: 2, d: 1, k: 1, w: Some(vec![w, w]), draws: vec![], o: Default::default() };
    let f = p.run();
    assert_eq!((f.inertia, &f.inertias[..], &f.centers[..]), (4.5 * 2f64.powi(400), &[4.5 * 2f64.powi(400)][..], &[0.0][..]));
    let s = 2f64.powi(-400);
    let o = MiniBatchOptions { reassignment_ratio: 0.0, ..Default::default() };
    let far = 2f64.powi(300);
    let m = Mini { x: vec![0.0, s, 3.0 * s, far], n: 4, d: 1, k: 2, w: Some(vec![1.0, 1.0, 1.0, 2f64.powi(500)]), start: vec![0.0, far], counts: None, rows: vec![], ends: vec![], picks: vec![], o };
    assert_eq!(m.run().inertia, 10.0 * s * s);
    assert_eq!(Mini { x: vec![-a, a], n: 2, k: 1, w: Some(vec![w, w]), start: vec![a], ..m }.run().inertia, 9.0 * 2f64.powi(400));
}

/// Decisions so close that f64 takes them as equal (SPEC.md, Sections 2, 3 and 5). check/close_decisions.py prints both answers, from exact fractions and
/// (spherical) 60 digits: that of the numbers given, and that of the numbers as f64 rounds them. The second one is wanted here.
#[test]
fn decisions_as_computed() {
    // running weights 1 + 2^-80, 1, 1, 300: the first counts as equal to the next two. Exactly, centres 1 and 2 would be the lightest.
    let o = MiniBatchOptions { reassignment_ratio: 0.5, max_no_improvement: None, ..Default::default() };
    let m = Mini { x: vec![0.0, 40.0, 41.0, 42.0], n: 4, d: 1, k: 4, w: Some(vec![2f64.powi(-80), 100.0, 100.0, 100.0]), start: vec![0.0, 10.0, 20.0, 40.0], counts: Some(vec![1.0, 1.0, 1.0, 0.0]), rows: vec![0, 1, 2, 3], ends: vec![4], picks: vec![1, 2], o };
    let f = m.run();
    assert_eq!((&f.centers[..], &f.counts[..], &f.labels[..], f.inertia, f.replaced), (&[40.0, 41.0, 20.0, 41.0][..], &[1.0, 1.0, 1.0, 300.0][..], &[2, 0, 1, 1][..], 100.0, 2));
    // the smoothed inertia falls by about 2^-59 of itself in each step, which f64 does not see: no improvement at step 3, where exactly there is one in all 5
    let m = Mini { x: vec![1.0], n: 1, d: 1, k: 1, w: None, start: vec![0.0], counts: Some(vec![2f64.powi(60)]), rows: vec![0; 5], ends: vec![1, 2, 3, 4, 5], picks: vec![], o: MiniBatchOptions { reassignment_ratio: 0.0, max_no_improvement: Some(1), ..o } };
    let f = m.run();
    assert_eq!((f.steps, f.stop, f.smoothed), (3, MiniBatchStop::NoImprovement, Some(1.0)));
    // the bar r max W: 0.4 is a little above 2/5 in f64, but 0.4 * 5 is rounded to 2, and a weight of 2 is not below it
    let m = Mini { x: vec![0.0, 9.0], n: 2, k: 2, start: vec![0.0, 9.0], counts: Some(vec![5.0, 0.0]), rows: vec![1, 1], ends: vec![2], picks: vec![0], o: MiniBatchOptions { reassignment_ratio: 0.4, ..o }, ..m };
    assert_eq!((m.run().replaced, m.run().counts), (0, vec![5.0, 2.0]));
    let m = Mini { o: MiniBatchOptions { reassignment_ratio: 0.4000000000000001, ..o }, ..m };
    assert_eq!((m.run().replaced, m.run().counts), (1, vec![5.0, 5.0]));
    // spherical: a row of weight 2^-70 moves the centre by 5e-22, which f64 does not see: `Fixed` after 1 iteration, exactly after 2
    let b = Ball { x: vec![3.0, 4.0, 1.0, 0.0], n: 2, d: 2, k: 1, w: Some(vec![1.0, 2f64.powi(-70)]), start: vec![3.0, 4.0], o: Default::default() };
    let f = b.run();
    assert_eq!((&f.labels[..], f.iterations, f.stop, f.objective), (&[0, 0][..], 1, Stop::Fixed, 1.0));
    near(&f.centers, &[0.6, 0.8], 1.0, "centre");
}

/// SPEC.md, Section 4, 1: with `max_iter` 1 the leaf {0} has the centre 2.45 and the largest inertia, 60.025, but one point can't be split; so the other
/// leaf, of 38.3, is. Values of check/close_decisions.py, from exact fractions.
#[test]
fn a_leaf_of_one_point_is_passed_over() {
    let b = Bi { x: vec![0.0, 4.9, 5.1, 5.1, 5.1, 10.0], n: 6, d: 1, k: 3, w: Some(vec![10.0, 10.0, 1.0, 1.0, 1.0, 1.0]), draws: vec![0.0, 0.99, 0.0, 0.99], o: BisectingOptions { max_iter: 1, ..Default::default() } };
    let f = b.run();
    assert_eq!((&f.labels[..], &f.sizes[..], f.splits[1].leaf, f.splits[1].start), (&[0, 1, 1, 1, 1, 2][..], &[1, 4, 1][..], 1, [1, 5]));
    near(&f.centers, &[2.45, 4.946153846153846, 10.0], 2.0, "centres");
    near(&f.inertias, &[60.025000000000006, 0.09230769230769165, 0.0], 16.0, "inertias");
    near(&[f.inertia], &[60.1173076923077], 16.0, "inertia");
}

/// Rows (1, 0), (1, t), (1, 10 t), (1, 11 t) from the first and the third, down to where check/ can no longer judge them (SPEC.md, Section 6): the
/// distances differ by a factor of 9 or more, so nothing is close here. Values of check/close_decisions.py, 300 digits.
#[test]
fn directions_close_together() {
    for t in [1e-9, 1e-14, 1e-20, 1e-100] {
        let p = Ball { x: vec![1.0, 0.0, 1.0, t, 1.0, 10.0 * t, 1.0, 11.0 * t], n: 4, d: 2, k: 2, w: None, start: vec![1.0, 0.0, 1.0, 10.0 * t], o: Default::default() };
        let f = p.run();
        assert_eq!((&f.labels[..], f.iterations, f.stop, f.objective), (&[0, 0, 1, 1][..], 2, Stop::Fixed, 4.0), "{t}");
        assert_eq!((f.centers[0], f.centers[2]), (1.0, 1.0));
        assert!((f.centers[1] / (0.5 * t) - 1.0).abs() < 1e-15 && (f.centers[3] / (10.5 * t) - 1.0).abs() < 1e-15, "{t}: {:?}", f.centers);
    }
}

/// The bar 2^-46 T_j of the spherical form is that of each centre by itself. By hand: the rows (1, e, 0) and (-1, e, 0) with e = 2^-21 add up to about
/// (0, 2^-20, 0), above their own bar 2^-45 but below 2^-16, that of the other centre with its one row of weight 2^30; so the direction is (0, 1, 0).
#[test]
fn each_centre_has_its_own_bar() {
    let e = 2f64.powi(-21);
    for turned in [false, true] {
        let mut start = [[0.0, 0.0, -1.0], [0.0, 0.8, 0.6]];
        if turned {
            start.reverse();
        }
        let b = Ball { x: vec![0.0, 0.0, -1.0, 1.0, e, 0.0, -1.0, e, 0.0], n: 3, d: 3, k: 2, w: Some(vec![2f64.powi(30), 1.0, 1.0]), start: start.concat(), o: Default::default() };
        let f = b.run();
        let (heavy, light) = (u32::from(turned), u32::from(!turned));
        assert_eq!((&f.labels[..], f.iterations, f.stop), (&[heavy, light, light][..], 2, Stop::Fixed));
        assert_eq!((&f.centers[3 * heavy as usize..][..3], &f.centers[3 * light as usize..][..3]), (&[0.0, 0.0, -1.0][..], &[0.0, 1.0, 0.0][..]));
        near(&[f.objective], &[2f64.powi(30) + 2f64.powi(-20)], 1.0, "objective");
    }
}
