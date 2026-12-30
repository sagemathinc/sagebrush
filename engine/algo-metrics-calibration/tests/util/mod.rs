#![allow(dead_code)]
use calibration::*;
use calibration_check::{self as check, Place};

/// splitmix64.
pub struct Rng(pub u64);
impl Rng {
    pub fn next(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9e3779b97f4a7c15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xbf58476d1ce4e5b9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94d049bb133111eb);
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
    pub fn vec(&mut self, n: usize, f: impl Fn(&mut Rng) -> f64) -> Vec<f64> {
        (0..n).map(|_| f(self)).collect()
    }
}

pub fn no() -> impl FnMut() -> bool {
    || false
}

pub fn margins(s: &Sigmoid, f: &[f64]) -> Vec<f64> {
    f.iter().map(|&f| s.log_odds_against(f)).collect()
}

/// Coefficients and probabilities against the margins.
pub fn outputs(s: &Sigmoid, f: &[f64]) {
    let p: Vec<_> = f.iter().map(|&f| s.probabilities(f)).collect();
    check::check_probabilities(f, &margins(s, f), s.a(), s.b(), &p).unwrap();
    assert!(s.predict(f, &mut no()).unwrap().iter().zip(&p).all(|(a, p)| *a == p[1]));
}

pub fn sigmoid(f: &[f64], y: &[bool], w: Option<&[f64]>) -> Sigmoid {
    let s = Sigmoid::fit(f, y, w, &mut no()).unwrap();
    let e = s.error().expect("a bound for the error");
    check::check_sigmoid(f, y, w, &margins(&s, f), e).unwrap();
    outputs(&s, f);
    s
}

pub fn isotonic(x: &[f64], y: &[f64], w: Option<&[f64]>, p: &IsotonicParams) -> Isotonic {
    let m = Isotonic::fit(x, y, w, p, &mut no()).unwrap();
    let (tx, ty) = m.thresholds();
    check::check_isotonic(x, y, w, m.increasing(), (p.low.unwrap_or(f64::MIN), p.high.unwrap_or(f64::MAX)), tx, ty).unwrap();
    if p.direction == Direction::Auto {
        check::check_direction(x, y, m.increasing()).unwrap();
    } else {
        assert_eq!(m.increasing(), p.direction == Direction::Increasing);
    }
    m
}

/// The logits that a table stands for, rounded, and their number of columns: for the choice of labels only.
pub fn logits(z: &[f64], k: usize, kind: Kind) -> (Vec<f64>, usize) {
    let log = |p: f64| (p + 1e-12).ln();
    match (kind, k) {
        (Kind::Logits, _) => (z.to_vec(), k),
        (Kind::Scores, _) => (z.iter().flat_map(|&v| [-v, v]).collect(), 2),
        (_, 1) => (z.iter().flat_map(|&p| [log(1.0 - p), log(p)]).collect(), 2),
        _ => (z.iter().map(|&p| log(p)).collect(), k),
    }
}

/// The numbers of a fit for check/.
pub fn table(numbers: &[f64], columns: usize, kind: Kind) -> check::Table<'_> {
    let form = match kind {
        Kind::Logits => check::Form::Logits,
        Kind::Scores => check::Form::Scores,
        Kind::Probabilities => check::Form::Probabilities,
    };
    check::Table { form, numbers, columns }
}

pub fn temperature(z: &[f64], k: usize, y: &[usize], w: Option<&[f64]>, kind: Kind, range: (f64, f64), width: f64) -> Temperature {
    let t = Temperature::fit(z, k, y, w, kind, range, &mut no()).unwrap();
    let place = match t.minimum {
        Minimum::Inside => Place::Inside,
        Minimum::Lower => Place::Lower,
        Minimum::Upper => Place::Upper,
        Minimum::Flat => Place::Flat,
    };
    let table = table(z, k, kind);
    check::check_temperature(&table, y, w, range, place, t.beta, t.bracket, width).unwrap();
    check::check_softmax(&table, t.beta, &t.predict(z, k, kind, &mut no()).unwrap()).unwrap();
    t
}

/// Predictions, for each rule outside the thresholds.
pub fn predictions(m: &Isotonic, outside: Outside, at: &[f64]) -> Vec<f64> {
    let (tx, ty) = m.thresholds();
    match m.predict(at, &mut no()) {
        Ok(v) => {
            if outside == Outside::Refuse {
                check::check_refused(tx, at, None).unwrap();
            }
            assert_eq!(v.len(), at.len());
            at.iter().zip(&v).for_each(|(&x, &v)| check::check_value(tx, ty, outside == Outside::Clip, x, v).unwrap());
            v
        }
        Err(Error::Outside { row }) if outside == Outside::Refuse => {
            check::check_refused(tx, at, Some(row)).unwrap();
            vec![]
        }
        Err(e) => panic!("{e}"),
    }
}

pub fn curve(p: &[f64], y: &[bool], bins: Bins) -> Curve {
    curve_as(p, y, bins, Convention::ScikitLearn);
    curve_as(p, y, bins, Convention::Exact)
}

pub fn curve_as(p: &[f64], y: &[bool], bins: Bins, convention: Convention) -> Curve {
    let c = calibration_curve(p, y, bins, convention, &mut no()).unwrap();
    let list: Vec<_> = c.bins.iter().map(|b| (b.index, b.count, b.positives, b.mean_score, b.share)).collect();
    let (m, quantile) = match bins {
        Bins::Uniform(m) => (m, false),
        Bins::Quantile(m) => (m, true),
    };
    check::check_curve(p, y, m, check::Edges { quantile, numpy: convention == Convention::ScikitLearn }, &list, c.expected_error, c.maximum_error).unwrap();
    c
}
