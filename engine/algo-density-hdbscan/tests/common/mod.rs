#![allow(dead_code)]
use hdbscan::*;
use hdbscan_check as ck;

pub struct Rng(pub u64);
impl Rng {
    /// SplitMix64.
    pub fn bits(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9e3779b97f4a7c15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xbf58476d1ce4e5b9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94d049bb133111eb);
        z ^ (z >> 31)
    }
    pub fn below(&mut self, n: usize) -> usize {
        ((self.bits() as u128 * n as u128) >> 64) as usize
    }
    pub fn unit(&mut self) -> f64 {
        (self.bits() >> 11) as f64 / (1u64 << 53) as f64
    }
    pub fn normal(&mut self) -> f64 {
        (-2.0 * (1.0 - self.unit()).ln()).sqrt() * (std::f64::consts::TAU * self.unit()).cos()
    }
    pub fn shuffled(&mut self, n: usize) -> Vec<usize> {
        let mut v: Vec<usize> = (0..n).collect();
        for i in (1..n).rev() {
            v.swap(i, self.below(i + 1));
        }
        v
    }
}

pub const CONVENTIONS: [Convention; 3] = [Convention::Merged, Convention::ScikitLearn(Path::Prims), Convention::ScikitLearn(Path::Brute)];

pub fn question<'a>(p: &Params, n: usize, d: &'a [f64]) -> ck::Question<'a> {
    let brute = p.convention == Convention::ScikitLearn(Path::Brute);
    let sklearn = p.convention != Convention::Merged;
    ck::Question {
        n,
        d,
        m: p.min_cluster_size,
        k: p.min_samples.unwrap_or(p.min_cluster_size),
        alpha: p.alpha,
        epsilon: p.epsilon,
        leaf: p.selection == Selection::Leaf,
        single: p.allow_single_cluster,
        max_size: p.max_cluster_size,
        scale_core: if sklearn { brute } else { p.scale_core },
        sklearn,
        brute,
    }
}

pub fn answer(c: &Clustering) -> ck::Answer {
    let h = &c.hierarchy;
    ck::Answer {
        labels: c.rows.iter().map(|&i| c.labels[i]).collect(),
        probabilities: c.rows.iter().map(|&i| c.probabilities[i]).collect(),
        core: c.core_distances.clone(),
        mst: c.mst.iter().map(|e| (e.a, e.b, e.weight)).collect(),
        nodes: (0..h.heights.len()).map(|v| (h.heights[v], h.children(h.n + v).unwrap().to_vec(), h.sizes[v])).collect(),
        rows: c.condensed.iter().map(|r| (r.parent, r.child, r.height, r.lambda, r.size)).collect(),
        stabilities: c.stabilities.clone(),
        selected: c.selected.clone(),
    }
}

/// Settings of all kinds that are valid for n points. `scale`: the size of the distances.
pub fn settings(r: &mut Rng, n: usize, scale: f64) -> Params {
    let m = 2 + r.below(5);
    Params {
        min_cluster_size: m,
        min_samples: if m <= n && r.below(3) == 0 { None } else { Some(1 + r.below(n.min(7))) },
        alpha: [1.0, 1.0, 1.0, 0.5, 1.3][r.below(5)],
        epsilon: [0.0, 0.0, 1.0, 2.0, 0.7, 3.5][r.below(6)] * scale,
        selection: [Selection::Eom, Selection::Eom, Selection::Leaf][r.below(3)],
        allow_single_cluster: r.below(2) == 0,
        max_cluster_size: (r.below(4) == 0).then(|| 2 + r.below(n)),
        scale_core: r.below(2) == 0,
        convention: CONVENTIONS[r.below(3)],
        ..Params::default()
    }
}

/// Runs both searches where possible, requires the same result, and checks it against the definitions.
pub fn checked(points: &[f64], d: usize, p: &Params) -> Clustering {
    let n = points.len() / d;
    let c = hdbscan(points, n, d, &Params { search: Search::Prim, ..*p }, &mut || false).unwrap();
    let power = match p.metric {
        Metric::Euclidean => 2.0,
        Metric::Manhattan => 1.0,
        Metric::Chebyshev => 0.0,
        Metric::Minkowski(q) => q,
    };
    let dist = ck::distance_matrix(points, d, power);
    let q = question(p, n, &dist);
    assert_eq!(ck::verify(&q, &answer(&c)), Ok(()), "{p:?} {points:?}");
    assert_eq!(ck::verify_rows(points, d, &c.rows, &c.labels, &c.probabilities), Ok(()));
    let search = if p.convention == Convention::Merged { Search::Tree } else { Search::Auto };
    let other = hdbscan(points, n, d, &Params { search, ..*p }, &mut || false).unwrap();
    assert_eq!(ck::verify(&q, &answer(&other)), Ok(()), "{p:?} {points:?}");
    assert_eq!(Clustering { mst: vec![], ..c.clone() }, Clustering { mst: vec![], ..other }, "{p:?} {points:?}");
    let of_matrix = hdbscan_matrix(&dist, n, p, &mut || false).unwrap();
    assert_eq!(c, of_matrix, "{p:?} {points:?}");
    c
}
