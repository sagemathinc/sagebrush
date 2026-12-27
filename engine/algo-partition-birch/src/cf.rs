//! Clustering features: BETULA (n, mean, S) and the classic (N, LS, SS) form.

/// Which feature arithmetic the tree uses.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FeatureForm {
    /// (n, mu, S), Lang & Schubert 2020, eqs. 1-4. The default.
    Betula,
    /// (N, LS, SS) as scikit-learn 1.9.1 keeps it; cancels far from 0. Comparison only.
    Classic,
}

/// One clustering feature. In the BETULA form `s` is S = sum w ||x - mean||^2, `ls` is empty
/// and the mean is the unevaluated sum `mean + low`: `mean` is that sum rounded to double,
/// `low` the rest (empty means zero; a single point has no rest). In the classic form `s`
/// holds SS = sum w ||x||^2, `ls` holds LS, `low` is empty and `mean` is the centroid as
/// scikit-learn computes it.
#[derive(Debug, Clone, PartialEq)]
pub struct Cf {
    pub n: f64,
    pub mean: Vec<f64>,
    pub low: Vec<f64>,
    pub s: f64,
    pub ls: Vec<f64>,
}

#[inline]
pub(crate) fn sqdist(a: &[f64], b: &[f64]) -> f64 {
    let mut acc = 0.0;
    for (x, y) in a.iter().zip(b.iter()) {
        let t = x - y;
        acc += t * t;
    }
    acc
}

#[inline]
fn dot(a: &[f64], b: &[f64]) -> f64 {
    let mut acc = 0.0;
    for (x, y) in a.iter().zip(b.iter()) {
        acc += x * y;
    }
    acc
}

/// Squared distance of two means given as `a + al` and `b + bl` (an empty low part is zero).
/// Each difference is computed as (b - a) + (bl - al).
#[inline]
pub(crate) fn sqdist_low(a: &[f64], al: &[f64], b: &[f64], bl: &[f64]) -> f64 {
    let mut acc = 0.0;
    match (al.is_empty(), bl.is_empty()) {
        (true, true) => return sqdist(a, b),
        (true, false) => return sqdist_low(b, bl, a, al),
        (false, true) => {
            for ((x, xl), y) in a.iter().zip(al).zip(b) {
                let t = (y - x) - xl;
                acc += t * t;
            }
        }
        (false, false) => {
            for (((x, xl), y), yl) in a.iter().zip(al).zip(b).zip(bl) {
                let t = (y - x) + (yl - xl);
                acc += t * t;
            }
        }
    }
    acc
}

/// (h + l) + inc as a rounded sum and its rest: Two-Sum, then Fast-Two-Sum (Shewchuk 1997,
/// Theorems 7 and 6).
#[inline]
fn add_low(h: f64, l: f64, inc: f64) -> (f64, f64) {
    let s = h + inc;
    let z = s - h;
    let e = (h - (s - z)) + (inc - z);
    let t = l + e;
    let hi = s + t;
    (hi, t - (hi - s))
}

/// Replace the mean `a + al` of weight `na` by the mean of it and `b + bl` of weight `nb`.
/// The step starts from the heavier side, so it is at most half the distance. `al` must have
/// full length; an empty `bl` is zero. Returns the squared distance of the two old means,
/// the same number as `sqdist_low`.
pub(crate) fn merge_mean(a: &mut [f64], al: &mut [f64], na: f64, b: &[f64], bl: &[f64], nb: f64) -> f64 {
    #[inline]
    fn run<'a>(a: &mut [f64], al: &mut [f64], b: &[f64], bl: impl Iterator<Item = &'a f64>, from_a: bool, f: f64) -> f64 {
        let mut d2 = 0.0;
        for (((x, xl), &y), &yl) in a.iter_mut().zip(al.iter_mut()).zip(b).zip(bl) {
            let delta = (y - *x) + (yl - *xl);
            d2 += delta * delta;
            (*x, *xl) = if from_a { add_low(*x, *xl, f * delta) } else { add_low(y, yl, -(f * delta)) };
        }
        d2
    }
    let from_a = nb <= na;
    let f = if from_a { nb } else { na } / (na + nb);
    if bl.is_empty() {
        run(a, al, b, std::iter::repeat(&0.0), from_a, f)
    } else {
        run(a, al, b, bl.iter(), from_a, f)
    }
}

impl Cf {
    /// The feature of one weighted point.
    pub fn point(form: FeatureForm, w: f64, x: &[f64]) -> Cf {
        match form {
            FeatureForm::Betula => Cf { n: w, mean: x.to_vec(), low: Vec::new(), s: 0.0, ls: Vec::new() },
            FeatureForm::Classic => {
                let ls: Vec<f64> = x.iter().map(|v| w * v).collect();
                let s = w * dot(x, x);
                Cf { n: w, mean: x.to_vec(), low: Vec::new(), s, ls }
            }
        }
    }

    /// Sum of squared deviations S (for the classic form: N * max(0, SS/N - ||c||^2)).
    pub fn sum_sq_dev(&self, form: FeatureForm) -> f64 {
        match form {
            FeatureForm::Betula => self.s,
            FeatureForm::Classic => self.n * self.classic_sq_radius().max(0.0),
        }
    }

    fn classic_sq_radius(&self) -> f64 {
        self.s / self.n - dot(&self.mean, &self.mean)
    }

    /// Radius sqrt(S/n).
    pub fn radius(&self, form: FeatureForm) -> f64 {
        match form {
            FeatureForm::Betula => (self.s / self.n).max(0.0).sqrt(),
            FeatureForm::Classic => self.classic_sq_radius().max(0.0).sqrt(),
        }
    }

    /// Squared radius of self merged with `b`, as the leaf test computes it.
    pub(crate) fn merged_sq_radius(&self, b: &Cf, form: FeatureForm) -> f64 {
        match form {
            FeatureForm::Betula => {
                let n = self.n + b.n;
                let s = self.s + b.s + (self.n / n * b.n) * sqdist_low(&self.mean, &self.low, &b.mean, &b.low);
                s / n
            }
            FeatureForm::Classic => {
                // scikit-learn 1.9.1 _CFSubcluster.merge_subcluster
                let ss = self.s + b.s;
                let n = self.n + b.n;
                let inv = 1.0 / n;
                let mut sq = 0.0;
                for (x, y) in self.ls.iter().zip(b.ls.iter()) {
                    let c = inv * (x + y);
                    sq += c * c;
                }
                ss / n - sq
            }
        }
    }

    /// self := self (+) b. `leaf_merge` selects scikit-learn's centroid rounding in the
    /// classic form ((1/N)*LS after a leaf merge, LS/N after an update).
    pub(crate) fn merge(&mut self, b: &Cf, form: FeatureForm, leaf_merge: bool) {
        match form {
            FeatureForm::Betula => {
                let n = self.n + b.n;
                let g = self.n / n * b.n;
                if self.low.is_empty() {
                    self.low = vec![0.0; self.mean.len()];
                }
                let d2 = merge_mean(&mut self.mean, &mut self.low, self.n, &b.mean, &b.low, b.n);
                self.s = self.s + b.s + g * d2;
                self.n = n;
            }
            FeatureForm::Classic => {
                self.n += b.n;
                self.s += b.s;
                for (l, bl) in self.ls.iter_mut().zip(b.ls.iter()) {
                    *l += bl;
                }
                let n = self.n;
                if leaf_merge {
                    let inv = 1.0 / n;
                    for (m, l) in self.mean.iter_mut().zip(self.ls.iter()) {
                        *m = inv * l;
                    }
                } else {
                    for (m, l) in self.mean.iter_mut().zip(self.ls.iter()) {
                        *m = l / n;
                    }
                }
            }
        }
    }

    /// The merge of a non-empty list of features, in order (scikit-learn builds the classic
    /// sum from zero and divides once).
    pub(crate) fn merge_all<'a, I: Iterator<Item = &'a Cf>>(mut it: I, form: FeatureForm) -> Option<Cf> {
        let first = it.next()?;
        match form {
            FeatureForm::Betula => {
                let mut acc = first.clone();
                for c in it {
                    acc.merge(c, form, false);
                }
                Some(acc)
            }
            FeatureForm::Classic => {
                let mut acc = Cf { n: 0.0, mean: vec![0.0; first.mean.len()], low: Vec::new(), s: 0.0, ls: vec![0.0; first.ls.len()] };
                acc.n += first.n;
                acc.s += first.s;
                for (l, bl) in acc.ls.iter_mut().zip(first.ls.iter()) {
                    *l += bl;
                }
                for c in it {
                    acc.n += c.n;
                    acc.s += c.s;
                    for (l, bl) in acc.ls.iter_mut().zip(c.ls.iter()) {
                        *l += bl;
                    }
                }
                let n = acc.n;
                for (m, l) in acc.mean.iter_mut().zip(acc.ls.iter()) {
                    *m = l / n;
                }
                Some(acc)
            }
        }
    }
}
