#![allow(dead_code)]
use dbscan::*;
use dbscan_check as ck;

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
}

/// The number of rounds of a random test: a part of `full`, or all of it if the variable DBSCAN_FULL is set.
pub fn rounds(full: usize, part: usize) -> usize {
    if full_run() { full } else { full / part }
}
pub fn full_run() -> bool {
    std::env::var_os("DBSCAN_FULL").is_some()
}

pub const METRICS: [(Metric, u32); 3] = [(Metric::Chebyshev, 0), (Metric::Manhattan, 1), (Metric::Euclidean, 2)];

pub fn claim(r: &Clustering) -> ck::Claim<'_> {
    ck::Claim { labels: &r.labels, core: &r.core, n_clusters: r.n_clusters }
}

/// Runs every search method, requires equal results, and checks one by the definitions.
pub fn all_ways(points: &[f64], d: usize, p: &Params, w: Option<&[f64]>) -> Clustering {
    let n = points.len() / d;
    let go = |search| dbscan(points, n, d, &Params { search, ..*p }, w, &mut || false);
    let r = go(Search::Brute).unwrap();
    assert_eq!(go(Search::Tree).as_ref(), Ok(&r), "tree {p:?} {points:?}");
    assert_eq!(go(Search::Auto).as_ref(), Ok(&r), "auto {p:?}");
    match go(Search::Grid) {
        Err(Error::GridUnsupported) => {}
        g => assert_eq!(g.as_ref(), Ok(&r), "grid {p:?} {points:?}"),
    }
    let metric = if p.metric == Metric::Minkowski(f64::INFINITY) { Metric::Chebyshev } else { p.metric };
    let norm = METRICS.iter().find(|m| m.0 == metric).map(|m| m.1);
    let test = match (metric, norm, p.arithmetic) {
        (_, Some(q), Arithmetic::Exact) => ck::Test::Exact(q),
        (_, Some(q), Arithmetic::Rounded) => ck::Test::Rounded(q),
        (Metric::Minkowski(q), ..) => ck::Test::Power(q),
        _ => unreachable!(),
    };
    assert_eq!(ck::verify_points(points, d, test, p.eps, w, p.min_samples, &claim(&r)), Ok(()), "{p:?} {points:?}");
    r
}
