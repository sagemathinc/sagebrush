#![allow(dead_code)]
use kmeans_variants as km;
use kmeans_variants::{Batches, BisectingOptions, Error, Largest, MiniBatchOptions, MiniBatchStop, Node, Points, SphericalOptions, Stop};
use kmeans_variants_check as ch;

pub const GO: fn() -> bool = || false;

/// The random tests make a twentieth of `n` rounds, or all with KMEANS_FULL=1; RESULTS.md has the full counts.
pub fn rounds(n: usize) -> usize {
    if std::env::var_os("KMEANS_FULL").is_some() { n } else { n / 20 }
}

pub struct Rng(pub u64);
impl Rng {
    pub fn next(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9E37_79B9_7F4A_7C15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
        z ^ (z >> 31)
    }
    pub fn below(&mut self, k: usize) -> usize {
        (self.next() % k as u64) as usize
    }
    pub fn unit(&mut self) -> f64 {
        (self.next() >> 11) as f64 / (1u64 << 53) as f64
    }
    /// kind 0: small integers; 1: quarters; 2: uniform; 3: clumps far from the origin; 4: mostly zero
    pub fn matrix(&mut self, kind: usize, n: usize, d: usize) -> Vec<f64> {
        let clumps: Vec<f64> = (0..4 * d).map(|_| 1e6 + 20.0 * self.unit()).collect();
        (0..n)
            .flat_map(|_| {
                let g = self.below(4);
                (0..d)
                    .map(|f| match kind {
                        0 => self.below(7) as f64 - 3.0,
                        1 => self.below(17) as f64 / 4.0 - 2.0,
                        2 => self.unit() * 2.0 - 1.0,
                        3 => clumps[g * d + f] + self.unit(),
                        _ => if self.below(6) == 0 { self.unit() } else { 0.0 },
                    })
                    .collect::<Vec<_>>()
            })
            .collect()
    }
}

pub fn dense(x: &[f64], n: usize, d: usize) -> Points<'_> {
    Points { values: x, rows: n, columns: d }
}
pub fn why(s: Stop) -> ch::Why {
    match s {
        Stop::Fixed => ch::Why::Fixed,
        Stop::Tolerance => ch::Why::Tolerance,
        Stop::MaxIter => ch::Why::MaxIter,
        Stop::Rounding => ch::Why::Rounding,
    }
}
pub fn some_weights(r: &mut Rng, n: usize) -> Option<Vec<f64>> {
    let one = r.below(n);
    match r.below(4) {
        0 => Some((0..n).map(|i| if i == one { 1.0 } else { r.below(3) as f64 }).collect()),
        1 => Some((0..n).map(|_| 0.1 + r.unit()).collect()),
        _ => None,
    }
}
pub fn some_rows(r: &mut Rng, x: &[f64], n: usize, d: usize, k: usize) -> Vec<f64> {
    (0..k).flat_map(|_| { let i = r.below(n); x[i * d..(i + 1) * d].to_vec() }).collect()
}

/// A mini-batch problem that owns its input.
#[derive(Clone, Debug)]
pub struct Mini {
    pub x: Vec<f64>,
    pub n: usize,
    pub d: usize,
    pub k: usize,
    pub w: Option<Vec<f64>>,
    pub start: Vec<f64>,
    pub counts: Option<Vec<f64>>,
    pub rows: Vec<u32>,
    pub ends: Vec<usize>,
    pub picks: Vec<u32>,
    pub o: MiniBatchOptions,
}
impl Mini {
    /// Batches of the given lengths and their picks, drawn evenly.
    pub fn draw(&mut self, r: &mut Rng, lengths: &[usize]) {
        (self.rows, self.ends, self.picks) = (vec![], vec![], vec![]);
        for &b in lengths {
            self.rows.extend((0..b).map(|_| r.below(self.n) as u32));
            self.ends.push(self.rows.len());
            if self.o.reassignment_ratio > 0.0 {
                let mut at: Vec<u32> = (0..b as u32).collect();
                for q in 0..km::picks_needed(self.k, b) {
                    let to = q + r.below(b - q);
                    at.swap(q, to);
                    self.picks.push(at[q]);
                }
            }
        }
    }
    pub fn run_with(&self, cancel: &mut dyn FnMut() -> bool) -> Result<km::MiniBatch, Error> {
        let b = Batches { rows: &self.rows, ends: &self.ends, picks: &self.picks };
        km::mini_batch(&dense(&self.x, self.n, self.d), self.w.as_deref(), &self.start, self.counts.as_deref(), self.k, &b, &self.o, cancel)
    }
    pub fn run(&self) -> km::MiniBatch {
        self.run_with(&mut { GO }).unwrap()
    }
    pub fn problem(&self) -> ch::Problem<'_> {
        ch::Problem { x: &self.x, n: self.n, d: self.d, w: self.w.as_deref() }
    }
    pub fn steps(&self) -> ch::Steps<'_> {
        let o = &self.o;
        ch::Steps {
            start: &self.start, counts: self.counts.as_deref(), k: self.k, rows: &self.rows, ends: &self.ends, picks: &self.picks,
            tol: o.tol, patience: o.max_no_improvement, ratio: o.reassignment_ratio, weighted: o.weighted_steps,
        }
    }
    pub fn check(&self, m: &km::MiniBatch) -> Result<ch::Verdict, String> {
        ch::check_mini_batch(&self.problem(), &self.steps(), &mini_result(m))
    }
}
pub fn mini_result(m: &km::MiniBatch) -> ch::MiniBatch {
    let end = match m.stop {
        MiniBatchStop::Batches => ch::End::Batches,
        MiniBatchStop::Tolerance => ch::End::Tolerance,
        MiniBatchStop::NoImprovement => ch::End::NoImprovement,
    };
    ch::MiniBatch { centers: m.centers.clone(), counts: m.counts.clone(), labels: m.labels.clone(), inertia: m.inertia, steps: m.steps, end, smoothed: m.smoothed, replaced: m.replaced }
}

/// A bisecting problem that owns its input.
#[derive(Clone, Debug)]
pub struct Bi {
    pub x: Vec<f64>,
    pub n: usize,
    pub d: usize,
    pub k: usize,
    pub w: Option<Vec<f64>>,
    pub draws: Vec<f64>,
    pub o: BisectingOptions,
}
impl Bi {
    pub fn run_with(&self, cancel: &mut dyn FnMut() -> bool) -> Result<km::Bisecting, Error> {
        km::bisecting(&dense(&self.x, self.n, self.d), self.w.as_deref(), self.k, &self.draws, &self.o, cancel)
    }
    pub fn run(&self) -> km::Bisecting {
        self.run_with(&mut { GO }).unwrap()
    }
    pub fn problem(&self) -> ch::Problem<'_> {
        ch::Problem { x: &self.x, n: self.n, d: self.d, w: self.w.as_deref() }
    }
    pub fn check(&self, b: &km::Bisecting) -> Result<ch::Verdict, String> {
        let q = ch::Cuts { k: self.k, draws: &self.draws, trials: self.o.trials, max_iter: self.o.max_iter, tol: self.o.tol, absolute: self.o.absolute_tol, by_size: self.o.split == Largest::Size };
        ch::check_bisecting(&self.problem(), &q, &bi_result(b))
    }
}
pub fn bi_result(b: &km::Bisecting) -> ch::Bisecting {
    let nodes: Vec<Result<[u32; 2], u32>> = b.tree.nodes().iter().map(|v| match v { Node::Split(c) => Ok(*c), Node::Leaf(j) => Err(*j) }).collect();
    ch::Bisecting {
        labels: b.labels.clone(), centers: b.centers.clone(), inertias: b.inertias.clone(), sizes: b.sizes.clone(), inertia: b.inertia,
        cuts: b.splits.iter().map(|s| ch::Cut { leaf: s.leaf, trial: s.trial, start: s.start, iterations: s.iterations, why: why(s.stop) }).collect(),
        node_centers: (0..nodes.len()).flat_map(|v| b.tree.center(v).unwrap()).collect(),
        nodes,
    }
}

/// A spherical problem that owns its input.
#[derive(Clone, Debug)]
pub struct Ball {
    pub x: Vec<f64>,
    pub n: usize,
    pub d: usize,
    pub k: usize,
    pub w: Option<Vec<f64>>,
    pub start: Vec<f64>,
    pub o: SphericalOptions,
}
impl Ball {
    pub fn run_with(&self, cancel: &mut dyn FnMut() -> bool) -> Result<km::Spherical, Error> {
        km::spherical(&dense(&self.x, self.n, self.d), self.w.as_deref(), &self.start, self.k, &self.o, cancel)
    }
    pub fn run(&self) -> km::Spherical {
        self.run_with(&mut { GO }).unwrap()
    }
    pub fn check(&self, s: &km::Spherical) -> Result<ch::Verdict, String> {
        let p = ch::Problem { x: &self.x, n: self.n, d: self.d, w: self.w.as_deref() };
        let q = ch::Turns { start: &self.start, k: self.k, max_iter: self.o.max_iter, tol: self.o.tol };
        ch::check_spherical(&p, &q, &ball_result(s))
    }
}
pub fn ball_result(s: &km::Spherical) -> ch::Spherical {
    ch::Spherical { labels: s.labels.clone(), centers: s.centers.clone(), objective: s.objective, iterations: s.iterations, why: why(s.stop) }
}

pub fn power(x: &[f64], e: i32) -> Vec<f64> {
    x.iter().map(|x| ch::times_power(*x, e)).collect()
}

pub fn random_mini(r: &mut Rng, wide: bool) -> Mini {
    let kind = r.below(5);
    let (n, d) = (1 + r.below(24), 1 + r.below(if wide { 140 } else { 9 }));
    let k = 1 + r.below(n.min(8));
    let x = r.matrix(kind, n, d);
    let start = if r.below(2) == 0 { some_rows(r, &x, n, d, k) } else { r.matrix(kind, k, d) };
    let w = some_weights(r, n);
    let counts = match r.below(4) {
        0 => Some((0..k).map(|_| r.below(4) as f64).collect()),
        1 => Some((0..k).map(|_| 30.0 * r.unit()).collect()),
        _ => None,
    };
    let o = MiniBatchOptions {
        tol: [0.0, 0.0, 1e-4, 0.05][r.below(4)],
        max_no_improvement: [None, None, Some(0), Some(1), Some(3), Some(10)][r.below(6)],
        reassignment_ratio: [0.0, 0.01, 0.01, 0.3, 1.0][r.below(5)],
        weighted_steps: r.below(3) > 0,
    };
    let mut m = Mini { x, n, d, k, w, start, counts, rows: vec![], ends: vec![], picks: vec![], o };
    let lengths: Vec<usize> = (0..r.below(12)).map(|_| 1 + r.below(12)).collect();
    m.draw(r, &lengths);
    m
}
pub fn random_bi(r: &mut Rng, wide: bool) -> Bi {
    let kind = r.below(5);
    let (n, d) = (1 + r.below(24), 1 + r.below(if wide { 140 } else { 9 }));
    let k = 1 + r.below(n.min(9));
    let x = r.matrix(kind, n, d);
    let w = some_weights(r, n);
    let trials = 1 + r.below(3);
    let draws = (0..2 * trials * (k - 1)).map(|_| if r.below(20) == 0 { r.below(4) as f64 / 4.0 } else { r.unit() }).collect();
    let o = BisectingOptions {
        split: if r.below(3) == 0 { Largest::Size } else { Largest::Inertia },
        trials,
        max_iter: [1, 2, 300, 300, 300][r.below(5)],
        tol: [0.0, 0.0, 1e-4, 0.3][r.below(4)],
        absolute_tol: r.below(2) == 0,
    };
    Bi { x, n, d, k, w, draws, o }
}
pub fn random_ball(r: &mut Rng, wide: bool) -> Ball {
    let kind = r.below(5);
    let (n, d) = (1 + r.below(24), 1 + r.below(if wide { 140 } else { 9 }));
    let k = 1 + r.below(n.min(8));
    let mut make = |n: usize| {
        let mut x = r.matrix(kind, n, d);
        x.chunks_mut(d).filter(|r| r.iter().all(|x| *x == 0.0)).for_each(|r| r[0] = 1.0);
        x
    };
    let (x, other) = (make(n), make(k));
    let start = if r.below(2) == 0 { some_rows(r, &x, n, d, k) } else { other };
    let w = some_weights(r, n);
    let o = SphericalOptions { max_iter: [1, 2, 300, 300, 300][r.below(5)], tol: [0.0, 0.0, 1e-4, 0.1][r.below(4)] };
    Ball { x, n, d, k, w, start, o }
}
