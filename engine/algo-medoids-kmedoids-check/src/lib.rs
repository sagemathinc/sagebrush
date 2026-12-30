//! Checks every output of the k-medoids crate against the definitions in SPEC.md, with its own exact arithmetic and none of the crate's code.
//! TD is always summed again from the distances: no nearest/second tables, no changes of TD. Slow on purpose: up to about 100 points.
mod nat;
pub use nat::{nearest, Nat, Num};

pub type Verdict = Result<(), String>;

macro_rules! need {
    ($c:expr, $($m:tt)*) => { if !$c { return Err(format!($($m)*)); } };
}

/// Exact distances and weighted costs of serving i (row) from j (column).
pub struct Input {
    pub n: usize,
    dist: Vec<Nat>,
    cost: Vec<Nat>,
    weight: Vec<Nat>,
    int: bool,
}

/// What the crate returned.
#[derive(Clone, Debug)]
pub struct Claim {
    pub medoids: Vec<usize>,
    pub labels: Vec<u32>,
    pub td: f64,
    pub td_int: Option<i128>,
    pub status: End,
    /// (removed, added, TD after it)
    pub swaps: Vec<(usize, usize, f64)>,
    pub passes: u64,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum End {
    Evaluated,
    SwapOptimal,
    Stable,
    Optimal,
    Limit,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Rule {
    /// The best exchange of all.
    Best,
    /// Each candidate in turn, with its best medoid.
    Eager,
}

fn weights(n: usize, w: Option<&[Num]>) -> (Vec<Nat>, bool) {
    match w {
        None => (vec![Nat::int(1); n], true),
        Some(w) => (w.iter().map(|x| x.size()).collect(), w.iter().all(|x| matches!(x, Num::I(_)))),
    }
}

impl Input {
    pub fn matrix(n: usize, d: &[Num], w: Option<&[Num]>) -> Input {
        assert_eq!(d.len(), n * n);
        Input::new(n, d.iter().map(|x| x.size()).collect(), w, d.iter().all(|x| matches!(x, Num::I(_))))
    }
    /// Points on a line, |x_i - x_j| without rounding.
    pub fn line(x: &[Num], w: Option<&[Num]>) -> Input {
        let gap = |a: Num, b: Num| {
            if a.below_zero() == b.below_zero() {
                return a.size().apart(&b.size());
            }
            let mut s = a.size();
            s.add(&b.size());
            s
        };
        let d = x.iter().flat_map(|&a| x.iter().map(move |&b| gap(a, b))).collect();
        Input::new(x.len(), d, w, x.iter().all(|x| matches!(x, Num::I(_))))
    }
    fn new(n: usize, dist: Vec<Nat>, w: Option<&[Num]>, int: bool) -> Input {
        let (weight, wint) = weights(n, w);
        let cost = dist.iter().enumerate().map(|(p, d)| d.mul(&weight[p / n])).collect();
        Input { n, dist, cost, weight, int: int && wint }
    }
    fn part(&self, at: &[usize]) -> Input {
        let pick = |v: &[Nat]| at.iter().flat_map(|&i| at.iter().map(move |&j| (i, j))).map(|(i, j)| v[i * self.n + j].clone()).collect();
        Input { n: at.len(), dist: pick(&self.dist), cost: pick(&self.cost), weight: at.iter().map(|&i| self.weight[i].clone()).collect(), int: self.int }
    }
    /// TD from the definition.
    pub fn total(&self, medoids: &[usize]) -> Nat {
        let mut s = Nat::zero();
        for row in self.cost.chunks(self.n) {
            if let Some(c) = medoids.iter().map(|&m| &row[m]).min() {
                s.add(c);
            }
        }
        s
    }
    fn least(&self, i: usize, medoids: &[usize]) -> usize {
        let row = &self.dist[i * self.n..];
        (0..medoids.len()).min_by_key(|&p| (&row[medoids[p]], medoids[p])).unwrap_or(0)
    }
    fn start_ok(&self, m: &[usize]) -> bool {
        !m.is_empty() && m.iter().all(|&i| i < self.n) && (0..m.len()).all(|a| !m[..a].contains(&m[a]))
    }
}

/// Medoids, labels and TD; every other check of a clustering begins with it.
pub fn clustering(g: &Input, k: usize, c: &Claim) -> Verdict {
    need!(c.medoids.len() == k, "{} medoids instead of {k}", c.medoids.len());
    need!(c.medoids.windows(2).all(|m| m[0] < m[1]) && c.medoids.iter().all(|&m| m < g.n), "medoids are not ascending points");
    need!(c.labels.len() == g.n, "{} labels", c.labels.len());
    for (i, &l) in c.labels.iter().enumerate() {
        need!(l as usize == g.least(i, &c.medoids), "label of point {i}");
    }
    let t = g.total(&c.medoids);
    need!(nearest(&t, c.td) && c.td.is_sign_positive(), "TD is not the nearest double, or -0.0");
    let want = if g.int && t < Nat::int(1 << 127) { true } else { false };
    match c.td_int {
        None => need!(!want, "no exact TD"),
        Some(v) => need!(want && v >= 0 && Nat::int(v as u128) == t, "wrong exact TD"),
    }
    Ok(())
}

fn plain(c: &Claim, end: End) -> Verdict {
    need!(c.status == end, "status {:?} instead of {end:?}", c.status);
    need!(c.swaps.is_empty(), "swaps listed");
    Ok(())
}

pub fn evaluated(g: &Input, medoids: &[usize], c: &Claim) -> Verdict {
    need!(g.start_ok(medoids), "bad medoids given");
    clustering(g, medoids.len(), c)?;
    plain(c, End::Evaluated)?;
    need!(c.passes == 0, "passes");
    need!(medoids.iter().all(|m| c.medoids.contains(m)), "other medoids");
    Ok(())
}

/// No exchange of a medoid for another point lowers TD.
pub fn swap_optimal(g: &Input, medoids: &[usize]) -> Verdict {
    let t = g.total(medoids);
    for p in 0..medoids.len() {
        for x in (0..g.n).filter(|x| !medoids.contains(x)) {
            let mut m = medoids.to_vec();
            m[p] = x;
            need!(g.total(&m) >= t, "exchanging {} for {x} lowers TD", medoids[p]);
        }
    }
    Ok(())
}

fn build_order(g: &Input, k: usize) -> Vec<usize> {
    let mut m = Vec::new();
    for _ in 0..k {
        let try_one = |x: usize| {
            let mut t = m.clone();
            t.push(x);
            g.total(&t)
        };
        let x = (0..g.n).filter(|x| !m.contains(x)).min_by_key(|&x| (try_one(x), x)).expect("k <= n");
        m.push(x);
    }
    m
}

pub fn build(g: &Input, k: usize, order: &[usize]) -> Verdict {
    need!(order == build_order(g, k), "not the medoids of BUILD in their order");
    Ok(())
}

struct Run {
    medoids: Vec<usize>,
    swaps: Vec<(usize, usize, Nat)>,
    passes: u64,
    end: End,
}

fn run(g: &Input, start: &[usize], rule: Rule, max: u64) -> Run {
    let mut m = start.to_vec();
    let mut now = g.total(&m);
    let mut swaps: Vec<(usize, usize, Nat)> = Vec::new();
    // the best exchange for x: (TD, position)
    let best_for = |m: &[usize], x: usize| {
        (0..m.len())
            .map(|p| {
                let mut t = m.to_vec();
                t[p] = x;
                (g.total(&t), p)
            })
            .min()
            .expect("k >= 1")
    };
    if rule == Rule::Best {
        loop {
            let best = (0..g.n).filter(|x| !m.contains(x)).map(|x| (best_for(&m, x), x)).map(|((t, p), x)| (t, x, p)).min();
            let passes = swaps.len() as u64 + 1;
            match best {
                Some((t, x, p)) if t < now => {
                    if swaps.len() as u64 == max {
                        return Run { medoids: m, swaps, passes, end: End::Limit };
                    }
                    swaps.push((m[p], x, t.clone()));
                    m[p] = x;
                    now = t;
                }
                _ => return Run { medoids: m, swaps, passes, end: End::SwapOptimal },
            }
        }
    }
    // step: number of points looked at; quiet: how many in a row without a swap, the swapped one included
    let (mut step, mut quiet) = (0u64, 0);
    let n = g.n as u64;
    loop {
        if quiet == n {
            return Run { medoids: m, swaps, passes: step.div_ceil(n), end: End::SwapOptimal };
        }
        let x = (step % n) as usize;
        step += 1;
        quiet += 1;
        if m.contains(&x) {
            continue;
        }
        let (t, p) = best_for(&m, x);
        if t < now {
            if swaps.len() as u64 == max {
                return Run { medoids: m, swaps, passes: step.div_ceil(n), end: End::Limit };
            }
            swaps.push((m[p], x, t.clone()));
            m[p] = x;
            now = t;
            quiet = 1;
        }
    }
}

fn same_run(r: &Run, c: &Claim) -> Verdict {
    need!(r.swaps.len() == c.swaps.len(), "{} swaps instead of {}", c.swaps.len(), r.swaps.len());
    for (q, (a, b)) in r.swaps.iter().zip(&c.swaps).enumerate() {
        need!((a.0, a.1) == (b.0, b.1), "swap {q} is {:?}, not {:?}", (b.0, b.1), (a.0, a.1));
        need!(nearest(&a.2, b.2), "TD after swap {q}");
    }
    need!(r.passes == c.passes, "{} passes instead of {}", c.passes, r.passes);
    Ok(())
}

fn sorted(m: &[usize]) -> Vec<usize> {
    let mut m = m.to_vec();
    m.sort();
    m
}

/// PAM, FastPAM1 (`Rule::Best`) or FasterPAM (`Rule::Eager`) from `start`; `None` starts from BUILD.
pub fn swapped(g: &Input, k: usize, start: Option<&[usize]>, rule: Rule, max: u64, c: &Claim) -> Verdict {
    let from = start.map_or_else(|| build_order(g, k), |s| s.to_vec());
    need!(g.start_ok(&from), "bad start");
    clustering(g, k, c)?;
    let r = run(g, &from, rule, max);
    same_run(&r, c)?;
    need!(sorted(&r.medoids) == c.medoids, "other medoids");
    need!(r.end == c.status, "status {:?} instead of {:?}", c.status, r.end);
    if c.status == End::SwapOptimal {
        swap_optimal(g, &c.medoids)?;
    }
    Ok(())
}

pub fn alternated(g: &Input, k: usize, start: Option<&[usize]>, max: u64, c: &Claim) -> Verdict {
    let mut m = sorted(&start.map_or_else(|| build_order(g, k), |s| s.to_vec()));
    need!(g.start_ok(&m), "bad start");
    clustering(g, k, c)?;
    let mut passes = 0;
    let end = loop {
        passes += 1;
        let home: Vec<usize> = (0..g.n).map(|i| if m.contains(&i) { i } else { m[g.least(i, &m)] }).collect();
        let next: Vec<usize> = m
            .iter()
            .map(|&old| {
                let part: Vec<usize> = (0..g.n).filter(|&i| home[i] == old).collect();
                let sum = |j: usize| {
                    let mut s = Nat::zero();
                    part.iter().for_each(|&i| s.add(&g.cost[i * g.n + j]));
                    s
                };
                // the old medoid stays unless another one is strictly better
                part.iter().map(|&j| (sum(j), j != old, j)).min().expect("a medoid is in its cluster").2
            })
            .collect();
        let next = sorted(&next);
        if next == m {
            break End::Stable;
        }
        if passes > max {
            break End::Limit;
        }
        m = next;
    };
    need!(m == c.medoids, "other medoids");
    need!(passes == c.passes, "{} rounds instead of {passes}", c.passes);
    plain(c, end)
}

/// The lexicographically first optimal k-subset, by trying all of them.
pub fn optimum(g: &Input, k: usize) -> Vec<usize> {
    fn go(g: &Input, k: usize, m: &mut Vec<usize>, best: &mut Option<(Nat, Vec<usize>)>) {
        if m.len() == k {
            let t = g.total(m);
            if best.as_ref().is_none_or(|b| t < b.0) {
                *best = Some((t, m.clone()));
            }
            return;
        }
        for x in m.last().map_or(0, |x| x + 1)..g.n {
            m.push(x);
            go(g, k, m, best);
            m.pop();
        }
    }
    let mut best = None;
    go(g, k, &mut Vec::new(), &mut best);
    best.expect("1 <= k <= n").1
}

/// `passes` of the exact search is its number of nodes, which has no definition to check but its limit.
pub fn exact(g: &Input, k: usize, max: u64, c: &Claim) -> Verdict {
    clustering(g, k, c)?;
    plain(c, End::Optimal)?;
    need!(c.passes <= max && c.passes >= k as u64, "nodes");
    need!(c.medoids == optimum(g, k), "not the first optimal set");
    Ok(())
}

/// The least TD on a line, from all cuts of the sorted points into k runs and all medoids of each run: O(n^3 + k n^2).
fn line_least(g: &Input, x: &[Num], k: usize) -> Nat {
    let n = g.n;
    let mut by: Vec<usize> = (0..n).collect();
    let left = |a: usize, b: usize| {
        let (p, q) = (x[a], x[b]);
        match (p.below_zero(), q.below_zero()) {
            (true, false) => std::cmp::Ordering::Less,
            (false, true) => std::cmp::Ordering::Greater,
            (false, false) => p.size().cmp(&q.size()),
            (true, true) => q.size().cmp(&p.size()),
        }
    };
    by.sort_by(|&a, &b| left(a, b));
    // run[a][b]: sums of a..=b for every medoid at once
    let mut run = vec![vec![Nat::zero(); n]; n];
    for a in 0..n {
        let mut s = vec![Nat::zero(); n];
        for b in a..n {
            for (j, t) in s.iter_mut().enumerate() {
                t.add(&g.cost[by[b] * n + by[j]]);
            }
            run[a][b] = s[a..=b].iter().min().expect("not empty").clone();
        }
    }
    let mut best: Vec<Option<Nat>> = (0..n).map(|b| Some(run[0][b].clone())).collect();
    for _ in 1..k {
        best = (0..n)
            .map(|b| {
                let cut = |a: usize| {
                    best[a - 1].clone().map(|mut t| {
                        t.add(&run[a][b]);
                        t
                    })
                };
                (1..=b).filter_map(cut).min()
            })
            .collect();
    }
    best[n - 1].clone().expect("k <= n")
}

pub fn line(x: &[Num], w: Option<&[Num]>, k: usize, c: &Claim) -> Verdict {
    need!(w.is_none_or(|w| w.iter().all(|w| !w.below_zero())), "negative weight");
    let g = Input::line(x, w);
    clustering(&g, k, c)?;
    plain(c, End::Optimal)?;
    need!(c.passes == 0, "passes");
    need!(g.total(&c.medoids) == line_least(&g, x, k), "not optimal");
    Ok(())
}

pub fn clara(g: &Input, k: usize, samples: &[Vec<usize>], max: u64, number: usize, c: &Claim) -> Verdict {
    clustering(g, k, c)?;
    let mut best: Option<(Nat, usize, Run)> = None;
    for (q, s) in samples.iter().enumerate() {
        let at = sorted(s);
        let part = g.part(&at);
        let mut r = run(&part, &build_order(&part, k), Rule::Best, max);
        r.medoids = r.medoids.iter().map(|&i| at[i]).collect();
        r.swaps = r.swaps.into_iter().map(|(a, b, t)| (at[a], at[b], t)).collect();
        let t = g.total(&r.medoids);
        if best.as_ref().is_none_or(|b| t < b.0) {
            best = Some((t, q, r));
        }
    }
    let Some((_, q, r)) = best else { return Err("no sample".into()) };
    need!(q == number, "sample {number} instead of {q}");
    need!(sorted(&r.medoids) == c.medoids, "other medoids");
    same_run(&r, c)?;
    let end = if r.end == End::Limit { End::Limit } else { End::Evaluated };
    need!(c.status == end, "status {:?} instead of {end:?}", c.status);
    Ok(())
}

/// Is a within b * c / 2^53 (and `slack` smallest subnormals) of b?
fn close(a: &Nat, b: &Nat, c: u64, slack: u64) -> bool {
    let mut room = b.times(c);
    room.add(&Num::F(f64::from_bits(1)).size().times(slack).up(53));
    a.apart(b).up(53) <= room
}

/// Each value to 4 units of 2^-53, the mean to 2 n + 10 of them or 2^-1000.
pub fn gap(g: &Input, medoids: &[usize], values: &[f64], mean: Option<f64>) -> Verdict {
    need!(g.start_ok(medoids), "bad medoids given");
    need!(values.len() == g.n, "{} values", values.len());
    let (mut sum, mut all) = (Nat::zero(), Nat::zero());
    for (i, &v) in values.iter().enumerate() {
        let mut d: Vec<&Nat> = medoids.iter().map(|&m| &g.dist[i * g.n + m]).collect();
        d.sort();
        need!((0.0..=1.0).contains(&v), "value {i} out of range");
        if d.len() == 1 || d[0].is_zero() {
            need!(v == 1.0, "value {i}");
        } else {
            need!(close(&Num::F(v).size().mul(d[1]), &d[1].apart(d[0]), 4, 0), "value {i}");
        }
        sum.add(&Num::F(v).size().mul(&g.weight[i]));
        all.add(&g.weight[i]);
    }
    match mean {
        None => need!(all.is_zero(), "no mean"),
        Some(m) => {
            need!(!all.is_zero() && m.is_finite() && m >= 0.0, "a mean");
            let a = Num::F(m).size().mul(&all);
            need!(close(&a, &sum, 2 * g.n as u64 + 10, 0) || a.apart(&sum).up(1000) <= all, "wrong mean");
        }
    }
    Ok(())
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Metric {
    Euclidean,
    SquaredEuclidean,
    Manhattan,
    Chebyshev,
}

/// Each distance within (d + 4) 2^-53 of the exact one, relative, and d + 1 smallest subnormals.
pub fn distances(points: &[f64], d: usize, metric: Metric, out: &[f64]) -> Verdict {
    let n = points.len() / d;
    need!(out.len() == n * n, "{} distances", out.len());
    for (p, &v) in out.iter().enumerate() {
        need!(v.is_finite() && v >= 0.0, "distance {p}");
        need!(v.to_bits() == out[p % n * n + p / n].to_bits(), "not symmetric at {p}");
        let (a, b) = (&points[p / n * d..][..d], &points[p % n * d..][..d]);
        let mut sum = Nat::zero();
        for (&x, &y) in a.iter().zip(b) {
            let (s, t) = (Num::F(x).size(), Num::F(y).size());
            let e = if (x < 0.0) == (y < 0.0) {
                s.apart(&t)
            } else {
                let mut u = s;
                u.add(&t);
                u
            };
            match metric {
                Metric::Manhattan => sum.add(&e),
                Metric::Chebyshev => sum = sum.max(e),
                _ => sum.add(&e.mul(&e)),
            }
        }
        let v = Num::F(v).size();
        let (c, slack) = (d as u64 + 4, d as u64 + 1);
        if metric == Metric::Euclidean {
            // (v^2 is off by twice as much; roots near the subnormals: v moved by the slack)
            let s = Num::F(f64::from_bits(1)).size().times(slack);
            let mut hi = v.clone();
            hi.add(&s);
            let lo = if v > s { v.apart(&s) } else { Nat::zero() };
            let below = |a: &Nat, b: &Nat| *a <= *b || close(a, b, 2 * c + 1, 0);
            let tiny = v < Num::F(f64::MIN_POSITIVE).size();
            let ok = if tiny { below(&lo.mul(&lo), &sum) && below(&sum, &hi.mul(&hi)) } else { close(&v.mul(&v), &sum, 2 * c + 1, 0) };
            need!(ok, "distance {p}");
        } else {
            need!(close(&v, &sum, if metric == Metric::Chebyshev { 1 } else { c }, if metric == Metric::SquaredEuclidean { slack } else { 0 }), "distance {p}");
        }
    }
    Ok(())
}
