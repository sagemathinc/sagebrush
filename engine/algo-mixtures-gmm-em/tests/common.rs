#![allow(dead_code)]
use gmm_em::*;
use gmm_em_check as check;

pub struct Rng(pub u64);

impl Rng {
    pub fn next(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9e37_79b9_7f4a_7c15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
        z ^ (z >> 31)
    }
    pub fn below(&mut self, n: usize) -> usize {
        (self.next() % n as u64) as usize
    }
    pub fn unit(&mut self) -> f64 {
        (self.next() >> 11) as f64 / (1u64 << 53) as f64
    }
    pub fn normal(&mut self) -> f64 {
        (-2.0 * (1.0 - self.unit()).ln()).sqrt() * (std::f64::consts::TAU * self.unit()).cos()
    }
}

pub const KINDS: [Kind; 4] = [Kind::Full, Kind::Tied, Kind::Diag, Kind::Spherical];

pub fn shape(kind: Kind) -> check::Shape {
    match kind {
        Kind::Full => check::Shape::Full,
        Kind::Tied => check::Shape::Tied,
        Kind::Diag => check::Shape::Diag,
        Kind::Spherical => check::Shape::Spherical,
    }
}

/// n points around k centres, with correlated coordinates.
pub fn cloud(rng: &mut Rng, n: usize, d: usize, k: usize, apart: f64) -> Vec<f64> {
    let centres: Vec<f64> = (0..k * d).map(|_| apart * rng.normal()).collect();
    let mut x = vec![];
    for _ in 0..n {
        let c = rng.below(k);
        let mut last = 0.0;
        for j in 0..d {
            last = 0.5 * last + rng.normal();
            x.push(centres[c * d + j] + last);
        }
    }
    x
}

pub fn soft(rng: &mut Rng, n: usize, k: usize) -> Vec<f64> {
    let mut r = vec![];
    for _ in 0..n {
        let row: Vec<f64> = (0..k).map(|_| rng.unit() + 1e-3).collect();
        let s: f64 = row.iter().sum();
        r.extend(row.iter().map(|v| v / s));
    }
    r
}

pub fn quiet() -> impl FnMut() -> bool {
    || false
}

/// `x`: the training points.
pub fn claim(f: &Fit, x: &[f64]) -> check::Claim {
    let total = f.final_bound * f.total_weight;
    let d = f.model.dim();
    let post = f.model.posterior(&Data::new(x, x.len() / d, d).unwrap(), &mut quiet()).unwrap();
    assert_eq!(post.labels, f.labels);
    check::Claim {
        weights: f.model.weights().to_vec(),
        means: f.model.means().to_vec(),
        cov: f.model.covariances().to_vec(),
        factors: f.model.precision_factors().to_vec(),
        history: f.history.clone(),
        lower_bound: f.lower_bound,
        final_bound: f.final_bound,
        total_weight: f.total_weight,
        n_iter: f.n_iter as u64,
        converged: f.converged,
        log_prob: post.log_prob,
        resp: post.resp,
        labels: f.labels.clone(),
        n_parameters: f.model.n_parameters(),
        aic: f.model.aic(total),
        bic: f.model.bic(total, f.total_weight),
    }
}

pub fn problem<'a>(x: &'a [f64], d: usize, k: usize, o: &Options<'a>) -> check::Problem<'a> {
    check::Problem { x, n: x.len() / d, d, k, shape: shape(o.kind), reg: o.reg, floor: o.mass_floor, tol: o.tol, max_iter: o.max_iter as usize, weight: o.sample_weight }
}

pub fn from_resp(r: &[f64]) -> Init<'_> {
    Init { resp: Some(r), ..Init::default() }
}

pub fn run(x: &[f64], d: usize, k: usize, r: &[f64], o: &Options) -> Result<Fit, Error> {
    fit(&Data::new(x, x.len() / d, d)?, k, &from_resp(r), o, &mut quiet())
}
