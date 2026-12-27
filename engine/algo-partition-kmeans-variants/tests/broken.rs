//! check/ refuses broken results: each fault is put into the results of many random problems, and each time it must be found.
mod common;
use common::*;
use kmeans_variants_check::*;
use std::collections::BTreeMap;

/// How often each fault was planted; panics where one is accepted.
#[derive(Default)]
struct Faults(BTreeMap<&'static str, usize>);
impl Faults {
    fn refused(&mut self, name: &'static str, round: usize, answer: Result<Verdict, String>) {
        // an open run has only certificates, and those are held to account in check/tests
        if answer == Ok(Verdict::Open) {
            return;
        }
        assert!(answer.is_err(), "{name}, round {round}: accepted as {answer:?}");
        *self.0.entry(name).or_default() += 1;
    }
    fn done(self, kinds: usize) {
        println!("{:?}", self.0);
        assert_eq!(self.0.len(), kinds);
        self.0.iter().for_each(|(name, count)| assert!(*count >= rounds(100), "{name}: only {count}"));
    }
}

fn row(x: &[f64], d: usize, i: usize) -> &[f64] {
    &x[i * d..(i + 1) * d]
}
fn between(a: &[f64], b: &[f64]) -> f64 {
    a.iter().zip(b).map(|(a, b)| (a - b).powi(2)).sum()
}
fn largest(x: &[f64]) -> f64 {
    x.iter().fold(0.0, |m, x| m.max(x.abs()))
}

/// The steps in plain f64, right or with one of two mistakes.
#[derive(Clone, Copy, PartialEq)]
enum Way {
    Right,
    /// The learning rate is one over the number of batches the centre took part in, not over its weight.
    RatePerBatch,
    /// A replaced centre keeps its old weight.
    OldWeight,
    /// A replaced centre starts with weight 0.
    ZeroWeight,
}
fn plain(m: &Mini, way: Way) -> MiniBatch {
    let (k, d) = (m.k, m.d);
    let mut c = m.start.clone();
    let mut w = m.counts.clone().unwrap_or(vec![0.0; k]);
    let mut turns = vec![0.0; k];
    let unit = |i: usize| if m.o.weighted_steps { m.w.as_ref().map_or(1.0, |w| w[i]) } else { 1.0 };
    let near = |x: &[f64], c: &[f64]| (0..k).min_by(|a, b| between(x, row(c, d, *a)).total_cmp(&between(x, row(c, d, *b)))).unwrap();
    let (mut from, mut pick, mut since, mut replaced, mut smoothed) = (0, 0, 0, 0, None);
    for (t, &to) in m.ends.iter().enumerate() {
        let batch: Vec<usize> = m.rows[from..to].iter().map(|i| *i as usize).collect();
        from = to;
        since += batch.len();
        let test = w.contains(&0.0) || since >= 10 * k;
        if test {
            since = 0;
        }
        let old = c.clone();
        let mut inertia = 0.0;
        let (mut s, mut b) = (vec![0.0; k * d], vec![0.0; k]);
        for i in batch.iter().copied() {
            let j = near(row(&m.x, d, i), &old);
            inertia += unit(i) * between(row(&m.x, d, i), row(&old, d, j));
            b[j] += unit(i);
            (0..d).for_each(|f| s[j * d + f] += unit(i) * m.x[i * d + f]);
        }
        for j in (0..k).filter(|j| b[*j] > 0.0) {
            turns[j] += 1.0;
            let rate = if way == Way::RatePerBatch { 1.0 / turns[j] } else { b[j] / (w[j] + b[j]) };
            (0..d).for_each(|f| c[j * d + f] += rate * (s[j * d + f] / b[j] - c[j * d + f]));
            w[j] += b[j];
        }
        if m.o.reassignment_ratio > 0.0 {
            let most = kmeans_variants::picks_needed(k, batch.len());
            let picks = &m.picks[pick..pick + most];
            pick += most;
            if test {
                let bar = m.o.reassignment_ratio * w.iter().copied().fold(0.0, f64::max);
                let mut light: Vec<usize> = (0..k).filter(|j| w[*j] < bar).collect();
                light.sort_by(|a, b| w[*a].total_cmp(&w[*b]));
                light.truncate(batch.len() / 2);
                light.sort();
                let least = (0..k).filter(|j| !light.contains(j)).map(|j| w[j]).fold(f64::INFINITY, f64::min);
                for (j, p) in light.iter().zip(picks) {
                    c[j * d..(j + 1) * d].copy_from_slice(row(&m.x, d, batch[*p as usize]));
                    match way {
                        Way::OldWeight => {}
                        Way::ZeroWeight => w[*j] = 0.0,
                        _ => w[*j] = least,
                    }
                    replaced += 1;
                }
            }
        }
        if t > 0 {
            let part = (2.0 * batch.len() as f64 / (m.n as f64 + 1.0)).min(1.0);
            let i = inertia / batch.len() as f64;
            smoothed = Some(smoothed.map_or(i, |e: f64| e * (1.0 - part) + i * part));
        }
    }
    let labels: Vec<u32> = (0..m.n).map(|i| near(row(&m.x, d, i), &c) as u32).collect();
    let inertia = (0..m.n).map(|i| m.w.as_ref().map_or(1.0, |w| w[i]) * between(row(&m.x, d, i), row(&c, d, labels[i] as usize))).sum();
    MiniBatch { centers: c, counts: w, labels, inertia, steps: m.ends.len(), end: End::Batches, smoothed, replaced }
}

#[test]
fn mini_batches() {
    let mut r = Rng(11);
    let mut f = Faults::default();
    let (mut agree, mut clear) = (0, 0);
    for round in 0..rounds(3000) {
        let mut m = random_mini(&mut r, false);
        let good = mini_result(&m.run());
        let size = largest(&m.x).max(largest(&m.start)).max(1e-3);
        let check = |b: &MiniBatch| check_mini_batch(&m.problem(), &m.steps(), b);
        let mut say = |name, change: &dyn Fn(&mut MiniBatch)| {
            let mut b = good.clone();
            change(&mut b);
            f.refused(name, round, check(&b));
        };
        let (i, j, q) = (r.below(m.n), r.below(m.k), r.below(m.k * m.d));
        let x = row(&m.x, m.d, i);
        let (mine, other) = (between(x, row(&good.centers, m.d, good.labels[i] as usize)), between(x, row(&good.centers, m.d, j)));
        if other > mine + 1e-6 * size * size {
            say("a farther label", &|b| b.labels[i] = j as u32);
        }
        say("no such label", &|b| b.labels[i] = m.k as u32);
        say("a label too few", &|b| { b.labels.pop(); });
        say("a centre off by 1e-12", &|b| b.centers[q] += 1e-12 * size);
        say("NaN in a centre", &|b| b.centers[q] = f64::NAN);
        say("NaN for a weight", &|b| b.counts[j] = f64::NAN);
        say("NaN for the inertia", &|b| b.inertia = f64::NAN);
        say("infinite inertia", &|b| b.inertia = f64::INFINITY);
        say("inertia with 1e-12 more", &|b| b.inertia = b.inertia * (1.0 + 1e-12) + f64::MIN_POSITIVE);
        say("one step more", &|b| b.steps += 1);
        say("a replacement not counted", &|b| b.replaced += 1);
        for (end, name) in [(End::Batches, "end: batches"), (End::Tolerance, "end: tolerance"), (End::NoImprovement, "end: no improvement")] {
            if good.end != end {
                say(name, &|b| b.end = end);
            }
        }
        if good.counts[j] > 0.0 {
            say("a weight with 1e-12 more", &|b| b.counts[j] *= 1.0 + 1e-12);
            say("a weight lost", &|b| b.counts[j] = 0.0);
        }
        if good.inertia > 0.0 {
            say("half the inertia", &|b| b.inertia *= 0.5);
        }
        if good.smoothed.is_some_and(|e| e > 1e-6 * size * size) {
            say("smoothed inertia with 1e-9 more", &|b| b.smoothed = b.smoothed.map(|e| e * (1.0 + 1e-9)));
            say("NaN for the smoothed inertia", &|b| b.smoothed = Some(f64::NAN));
            say("no smoothed inertia", &|b| b.smoothed = None);
        }
        // the whole run done wrongly
        (m.o.tol, m.o.max_no_improvement) = (0.0, None);
        let good = mini_result(&m.run());
        let check = |b: &MiniBatch| check_mini_batch(&m.problem(), &m.steps(), b);
        let differs = |b: &MiniBatch| {
            let far = |a: &[f64], b: &[f64], t: f64| a.iter().zip(b).any(|(a, b)| (a - b).abs() > t);
            far(&b.centers, &good.centers, 1e-6 * size) || far(&b.counts, &good.counts, 1e-6)
        };
        let right = plain(&m, Way::Right);
        if check(&good) == Ok(Verdict::Clear) {
            clear += 1;
            // its averages of equal points are off in the last bit, which can turn a tie between two equal centres
            if differs(&right) || right.labels != good.labels || right.replaced != good.replaced {
                continue;
            }
            agree += 1;
            for (way, name) in [(Way::RatePerBatch, "rate per batch"), (Way::OldWeight, "replaced, old weight"), (Way::ZeroWeight, "replaced, weight 0")] {
                let b = plain(&m, way);
                if differs(&b) {
                    f.refused(name, round, check(&b));
                }
            }
        }
    }
    println!("a plain f64 program agrees in {agree} of {clear} clear runs");
    assert!(agree * 100 > clear * 97);
    f.done(23);
}

#[test]
fn bisections() {
    let mut r = Rng(12);
    let mut f = Faults::default();
    for round in 0..rounds(4000) {
        let p = random_bi(&mut r, false);
        let fit = p.run();
        let good = bi_result(&fit);
        let size = largest(&p.x).max(1e-3);
        let q = Cuts { k: p.k, draws: &p.draws, trials: p.o.trials, max_iter: p.o.max_iter, tol: p.o.tol, absolute: p.o.absolute_tol, by_size: p.o.split == kmeans_variants::Largest::Size };
        assert!(check_bisecting(&p.problem(), &q, &good).is_ok());
        let mut say = |name, change: &dyn Fn(&mut Bisecting)| {
            let mut b = good.clone();
            change(&mut b);
            f.refused(name, round, check_bisecting(&p.problem(), &q, &b));
        };
        let (count, cuts) = (good.sizes.len(), good.cuts.len());
        let (i, j, v) = (r.below(p.n), r.below(count), r.below(good.nodes.len() * p.d));
        if j as u32 != good.labels[i] {
            say("another leaf", &|b| b.labels[i] = j as u32);
        }
        say("no such leaf", &|b| b.labels[i] = count as u32);
        say("a centre of the tree off by 1e-12", &|b| {
            b.node_centers[v] += 1e-12 * size;
            if let Err(leaf) = b.nodes[v / p.d] {
                b.centers[leaf as usize * p.d + v % p.d] = b.node_centers[v];
            }
        });
        say("a leaf with another centre than its node", &|b| b.centers[j * p.d] += 1e-12 * size);
        say("NaN in a centre", &|b| b.centers[j * p.d] = f64::NAN);
        say("NaN in the tree", &|b| b.node_centers[v] = f64::NAN);
        say("NaN for an inertia", &|b| b.inertias[j] = f64::NAN);
        say("NaN for the whole inertia", &|b| b.inertia = f64::NAN);
        say("inertia with 1e-12 more", &|b| b.inertia = b.inertia * (1.0 + 1e-12) + f64::MIN_POSITIVE);
        say("inertia of a leaf with 1e-12 more", &|b| b.inertias[j] = b.inertias[j] * (1.0 + 1e-12) + f64::MIN_POSITIVE);
        say("a size", &|b| b.sizes[j] += 1);
        if cuts > 0 {
            let t = r.below(cuts);
            say("two leaves exchanged", &|b| {
                b.labels.iter_mut().for_each(|l| *l = match *l { 0 => 1, 1 => 0, l => l });
                b.sizes.swap(0, 1);
                b.inertias.swap(0, 1);
                (0..p.d).for_each(|f| b.centers.swap(f, p.d + f));
            });
            say("one iteration more", &|b| b.cuts[t].iterations += 1);
            say("no iterations", &|b| b.cuts[t].iterations = 0);
            say("no such trial", &|b| b.cuts[t].trial = p.o.trials);
            say("start points exchanged", &|b| b.cuts[t].start.reverse());
            say("another start point", &|b| b.cuts[t].start[1] = b.cuts[t].start[0]);
            for why in [Why::Fixed, Why::Tolerance, Why::MaxIter, Why::Rounding] {
                if why != good.cuts[t].why {
                    say("another end", &|b| b.cuts[t].why = why);
                }
            }
        }
        // a run that stops early, one with another rule, and one with other draws
        let short = Cuts { k: p.k + 1, draws: &[&p.draws[..], &vec![0.5; 2 * p.o.trials]].concat(), ..q };
        if fit.splits.len() + 1 == p.k {
            let mut more = p.clone();
            (more.k, more.draws) = (p.k + 1, short.draws.to_vec());
            if p.k < p.n && more.run().splits.len() == p.k {
                f.refused("a cluster too few", round, check_bisecting(&p.problem(), &short, &good));
            }
        }
        let mut other = p.clone();
        other.o.split = if q.by_size { kmeans_variants::Largest::Inertia } else { kmeans_variants::Largest::Size };
        let b = bi_result(&other.run());
        if b.cuts.iter().zip(&good.cuts).any(|(a, b)| a.leaf != b.leaf) && check_bisecting(&p.problem(), &q, &good) == Ok(Verdict::Clear) {
            f.refused("the other choice of the leaf", round, check_bisecting(&p.problem(), &q, &b));
        }
        if p.o.trials > 1 && good.cuts.iter().any(|c| c.trial > 0) && good.cuts.iter().all(|c| c.trial == 1) {
            let mut first = p.clone();
            first.draws = p.draws.chunks(2 * p.o.trials).flat_map(|u| [&u[..2]; 3][..p.o.trials].concat()).collect();
            f.refused("the first trial kept", round, check_bisecting(&p.problem(), &q, &bi_result(&first.run())));
        }
        // predictions
        let y = r.matrix(2, 12, p.d);
        let y: Vec<f64> = y.iter().map(|x| x * size).collect();
        let (down, near) = fit.tree.predict(&y, 12, &mut { GO }).unwrap();
        let query = Problem { x: &y, n: 12, d: p.d, w: None };
        let predict = |down: &[u32], near: &[u32]| check_predict(&good.nodes, &good.node_centers, &query, down, near).map(|_| Verdict::Clear);
        let i = r.below(12);
        let mut bad = down.clone();
        bad[i] = j as u32;
        let far = between(row(&y, p.d, i), row(&good.centers, p.d, j)) > between(row(&y, p.d, i), row(&good.centers, p.d, near[i] as usize)) + 1e-6 * size * size;
        if bad != down && far {
            f.refused("prediction: another leaf", round, predict(&bad, &near));
            let mut bad = near.clone();
            bad[i] = j as u32;
            f.refused("prediction: not the nearest leaf", round, predict(&down, &bad));
        }
        if far && down != near {
            let same = (0..12).all(|i| down[i] == near[i] || { let d = |j: u32| between(row(&y, p.d, i), row(&good.centers, p.d, j as usize)); (d(down[i]) - d(near[i])).abs() < 1e-6 * size * size });
            if !same {
                f.refused("prediction: the nearest leaf for that of the tree", round, predict(&near, &near));
            }
        }
    }
    f.done(24);
}

#[test]
fn directions() {
    let mut r = Rng(13);
    let mut f = Faults::default();
    for round in 0..rounds(3000) {
        let p = random_ball(&mut r, false);
        let good = ball_result(&p.run());
        let q = Turns { start: &p.start, k: p.k, max_iter: p.o.max_iter, tol: p.o.tol };
        let problem = Problem { x: &p.x, n: p.n, d: p.d, w: p.w.as_deref() };
        let mut say = |name, change: &dyn Fn(&mut Spherical)| {
            let mut b = good.clone();
            change(&mut b);
            f.refused(name, round, check_spherical(&problem, &q, &b));
        };
        let (i, j, e) = (r.below(p.n), r.below(p.k), r.below(p.k * p.d));
        let x = row(&p.x, p.d, i);
        let cosine = |j: usize| x.iter().zip(row(&good.centers, p.d, j)).map(|(a, b)| a * b).sum::<f64>() / between(x, &vec![0.0; p.d]).sqrt();
        if cosine(j) < cosine(good.labels[i] as usize) - 1e-9 {
            say("a smaller cosine", &|b| b.labels[i] = j as u32);
        }
        say("no such label", &|b| b.labels[i] = p.k as u32);
        say("a centre not of length 1", &|b| b.centers[j * p.d..(j + 1) * p.d].iter_mut().for_each(|c| *c *= 1.0 + 1e-14));
        say("NaN in a centre", &|b| b.centers[e] = f64::NAN);
        say("NaN for the objective", &|b| b.objective = f64::NAN);
        say("infinite objective", &|b| b.objective = f64::INFINITY);
        say("objective with 1e-12 more", &|b| b.objective += 1e-12 * p.w.as_ref().map_or(p.n as f64, |w| w.iter().sum()));
        say("no iterations", &|b| b.iterations = 0);
        // after the first iteration rounding can decide between standing still and a move of 1e-16
        let clear = check_spherical(&problem, &q, &good) == Ok(Verdict::Clear);
        if clear {
            say("one iteration more", &|b| b.iterations += 1);
        }
        for why in [Why::Fixed, Why::Tolerance, Why::MaxIter, Why::Rounding] {
            if why != good.why && clear {
                say("another end", &|b| b.why = why);
            }
        }
        // turned by 1e-9: the length stays
        if p.d > 1 && !matches!(p.o.max_iter, 1 | 2) && good.labels.contains(&(j as u32)) {
            let c = row(&good.centers, p.d, j).to_vec();
            let (a, b) = (e % p.d, (e + 1) % p.d);
            if c[a].abs() + c[b].abs() > 1e-3 {
                say("a centre turned by 1e-9", &|g| {
                    g.centers[j * p.d + a] = c[a] - 1e-9 * c[b];
                    g.centers[j * p.d + b] = c[b] + 1e-9 * c[a];
                });
            }
        }
        // rows not brought to length 1
        let mut long = p.clone();
        long.x = p.x.chunks(p.d).enumerate().flat_map(|(i, r)| r.iter().map(move |x| x * (1 + i % 3) as f64)).collect();
        assert!(long.check(&p.run()).is_ok(), "round {round}: lengths do not matter");
        if p.w.is_some() {
            let mut even = p.clone();
            even.w = None;
            let b = ball_result(&even.run());
            let apart = b.centers.iter().zip(&good.centers).any(|(a, b)| (a - b).abs() > 1e-6);
            if apart && clear {
                f.refused("weights ignored", round, check_spherical(&problem, &q, &b));
            }
        }
    }
    f.done(12);
}

/// Wrong results that an underflow, or one loose centre, once let through: what the pack returned for weights 2^500 apart before such products were kept,
/// and a centre turned while another cluster's rows nearly cancel.
#[test]
fn once_accepted() {
    let h = 2f64.powi(500);
    let refused = |r: Result<Verdict, String>, why: &str| assert!(r.is_err(), "{why}: {r:?}");
    // the centre that must turn to (0, 1, 0) stays
    let (e, r) = (2f64.powi(-39), 0.5f64.sqrt());
    let x = [1.0, e, 0.0, -1.0, e, 0.0, 0.0, -1.0, 0.0, 0.0, -0.2, 1.0];
    let p = Problem { x: &x, n: 4, d: 3, w: Some(&[1.0, 1.0, h, 0.0]) };
    let q = Turns { start: &[0.0, 1.0, 1.0, 0.0, -1.0, 0.0], k: 2, max_iter: 300, tol: 0.0 };
    let b = Spherical { labels: vec![0, 0, 1, 0], centers: vec![0.0, r, r, 0.0, -1.0, 0.0], objective: h, iterations: 1, why: Why::Fixed };
    refused(check_spherical(&p, &q, &b), "a centre that should turn");
    refused(check_spherical(&p, &Turns { max_iter: 1, ..q }, &b), "a centre that should turn, one iteration");
    // the wrong leaf: 0 and q are split, not 0 and 2 q beside them
    let g = 2f64.powi(-290);
    let mut p = Bi { x: vec![0.0, 0.0, g, 0.0, 0.0, 1.0, 2.0 * g, 1.0, 0.0, 5.0], n: 5, d: 2, k: 4, w: None, draws: vec![0.0, 0.99, 0.0, 0.9, 0.0, 0.5], o: Default::default() };
    p.w = Some(vec![1.0, 1.0, 1.0, 1.0, h]);
    let mut b = bi_result(&p.run());
    b.cuts[2] = Cut { leaf: 0, trial: 0, start: [0, 1], iterations: 1, why: Why::Fixed };
    (b.labels, b.sizes, b.inertias, b.inertia) = (vec![0, 1, 2, 2, 3], vec![1, 1, 2, 1], vec![0.0; 4], 0.0);
    (b.centers, b.nodes) = (vec![0.0, 0.0, g, 0.0, g, 1.0, 0.0, 5.0], vec![Ok([1, 2]), Ok([3, 4]), Err(3), Ok([5, 6]), Err(2), Err(0), Err(1)]);
    b.node_centers[10..].copy_from_slice(&[0.0, 0.0, g, 0.0]);
    let q = Cuts { k: 4, draws: &p.draws, trials: 1, max_iter: 300, tol: 0.0, absolute: false, by_size: false };
    let r = check_bisecting(&p.problem(), &q, &b);
    assert!(r.as_ref().is_err_and(|e| e.contains("goes before")), "{r:?}");
    // an inertia that vanished
    let o = kmeans_variants::MiniBatchOptions { reassignment_ratio: 0.0, ..Default::default() };
    let m = Mini { x: vec![0.0, g, 1.0], n: 3, d: 1, k: 2, w: Some(vec![h, 1.0, h]), start: vec![0.0, 1.0], counts: None, rows: vec![], ends: vec![], picks: vec![], o };
    let good = mini_result(&m.run());
    assert!(check_mini_batch(&m.problem(), &m.steps(), &good).is_ok());
    refused(check_mini_batch(&m.problem(), &m.steps(), &MiniBatch { inertia: 0.0, ..good }), "no inertia");
    // a small coordinate that vanished from a mean, 2^-400 of the other one
    let t = 2f64.powi(-400);
    let m = Mini { x: vec![5.0, t, 9.0, 1.0], n: 2, d: 2, w: Some(vec![1.0, h]), start: vec![5.0, 0.0, 9.0, 1.0], rows: vec![0, 1], ends: vec![2], ..m };
    let good = mini_result(&m.run());
    assert!(check_mini_batch(&m.problem(), &m.steps(), &good).is_ok());
    refused(check_mini_batch(&m.problem(), &m.steps(), &MiniBatch { centers: vec![5.0, 0.0, 9.0, 1.0], ..good }), "a mean without its small coordinate");

    // rows 0 and 1 leave a sum of length t; that says nothing about the other centre
    for t in [1e-6, 1e-9, 1e-12, 1e-13] {
        let x = vec![1.0, 0.0, 0.0, -1.0, t, 0.0, 0.1, -1.0, 0.02, -0.1, -1.0, 0.05, 0.03, -1.0, -0.04];
        let p = Ball { x, n: 5, d: 3, k: 2, w: None, start: vec![0.0, 0.8, 0.6, 0.0, -1.0, 0.0], o: kmeans_variants::SphericalOptions { max_iter: 1, tol: 0.0 } };
        let good = ball_result(&p.run());
        let q = Turns { start: &p.start, k: 2, max_iter: 1, tol: 0.0 };
        let problem = Problem { x: &p.x, n: 5, d: 3, w: None };
        assert!(check_spherical(&problem, &q, &good).is_ok());
        for off in [1e-13, 1e-9, 1e-5, 1e-2] {
            let mut b = good.clone();
            b.centers[5] += off;
            let length = b.centers[3..].iter().map(|x| x * x).sum::<f64>().sqrt();
            b.centers[3..].iter_mut().for_each(|x| *x /= length);
            b.objective = (0..5).map(|i| { let (x, c) = (row(&p.x, 3, i), row(&b.centers, 3, b.labels[i] as usize)); x.iter().zip(c).map(|(x, c)| x * c).sum::<f64>() / x.iter().map(|x| x * x).sum::<f64>().sqrt() }).sum();
            refused(check_spherical(&problem, &q, &b), "a centre moved");
        }
    }
}
