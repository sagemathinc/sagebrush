#![allow(dead_code)]
use kmeans::*;
use kmeans_check::{Outcome, Problem, Rules, Why};

pub const GO: fn() -> bool = || false;

/// The size of a test: `short` for the plain `cargo test`, `long` if KMEANS_FULL is set.
pub fn size(short: usize, long: usize) -> usize {
    if std::env::var_os("KMEANS_FULL").is_some() { long } else { short }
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
    Points::Dense { values: Values::F64(x), rows: n, columns: d }
}

pub struct Sparse {
    pub starts: Vec<usize>,
    pub indices: Vec<u32>,
    pub values: Vec<f64>,
    pub d: usize,
}
impl Sparse {
    pub fn new(x: &[f64], d: usize) -> Self {
        let mut s = Sparse { starts: vec![0], indices: vec![], values: vec![], d };
        for row in x.chunks(d) {
            for (f, v) in row.iter().enumerate().filter(|(_, v)| **v != 0.0) {
                s.indices.push(f as u32);
                s.values.push(*v);
            }
            s.starts.push(s.values.len());
        }
        s
    }
    pub fn points(&self) -> Points<'_> {
        Points::Csr { starts: &self.starts, indices: &self.indices, values: Values::F64(&self.values), columns: self.d }
    }
}

pub fn outcome(f: &Fit) -> Outcome {
    let why = match f.stop {
        Stop::Labels => Why::Labels,
        Stop::Tolerance => Why::Tolerance,
        Stop::MaxIter => Why::Limit,
    };
    Outcome { labels: f.labels.clone(), inertia: f.inertia, centers: f.centers.clone(), iterations: f.iterations, why }
}
pub fn rules(o: &Options) -> Rules {
    Rules { max_iter: o.max_iter, tol: o.tol, center: o.center_columns, stop_on_equal_labels: o.stop_on_equal_labels }
}
pub fn problem<'a>(x: &'a [f64], n: usize, d: usize, w: Option<&'a [f64]>) -> Problem<'a> {
    Problem { x, n, d, w }
}
pub fn bits(f: &Fit) -> (Vec<u32>, u64, Vec<u64>, u32, Stop) {
    (f.labels.clone(), f.inertia.to_bits(), f.centers.iter().map(|x| x.to_bits()).collect(), f.iterations, f.stop)
}
pub fn elkan(o: &Options) -> Options {
    Options { algorithm: Algorithm::Elkan, ..*o }
}
