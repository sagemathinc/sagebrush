//! The filter: pairs (h, f) of which none dominates another.

/// a new point has to have h <= BETA h_j ...
pub const BETA: f64 = 0.999;
/// ... or f <= f_j - GAMMA h, for each entry j
pub const GAMMA: f64 = 1e-3;

/// no point with h > UPPER max(1, h at the start) is accepted
pub const UPPER: f64 = 10.0;

/// What rounding errors of f may hide in a comparison.
pub fn slack(a: f64, b: f64) -> f64 {
    10.0 * f64::EPSILON * a.abs().max(b.abs())
}

#[derive(Clone, Debug)]
pub struct Filter {
    pub entries: Vec<(f64, f64)>,
    /// largest h that is accepted
    pub upper: f64,
}

fn passes(h: f64, f: f64, (hj, fj): (f64, f64)) -> bool {
    h <= BETA * hj || f <= fj - GAMMA * h + slack(f, fj)
}

impl Filter {
    pub fn new(h0: f64) -> Self {
        Filter { entries: Vec::new(), upper: UPPER * h0.max(1.0) }
    }

    /// Acceptable to the filter and to the present point, if one is given.
    pub fn accepts(&self, h: f64, f: f64, now: Option<(f64, f64)>) -> bool {
        h <= self.upper && self.entries.iter().copied().chain(now).all(|e| passes(h, f, e))
    }

    /// Adds a pair and removes those it dominates. A pair with h = 0 would leave nothing to a restoration phase, so it is not taken.
    pub fn add(&mut self, h: f64, f: f64) {
        if !(h > 0.0) || !f.is_finite() || self.entries.iter().any(|&(a, b)| a <= h && b <= f) {
            return;
        }
        self.entries.retain(|&(a, b)| !(h <= a && f <= b));
        self.entries.push((h, f));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn entries_and_margins() {
        let mut q = Filter::new(2.0);
        assert_eq!(q.upper, 20.0);
        assert_eq!(Filter::new(0.1).upper, 10.0);
        q.add(1.0, 5.0);
        q.add(2.0, 3.0);
        q.add(2.0, 4.0); // dominated
        q.add(0.0, -9.0); // h = 0
        assert_eq!(q.entries, [(1.0, 5.0), (2.0, 3.0)]);
        q.add(0.5, 4.0); // dominates the first
        assert_eq!(q.entries, [(2.0, 3.0), (0.5, 4.0)]);
        // against (2, 3): h <= 1.998 or f <= 3 - 0.001 h; against (0.5, 4): h <= 0.4995 or f <= 4 - 0.001 h
        assert!(q.accepts(1.998, 3.998, None));
        assert!(!q.accepts(1.998, 3.9981, None));
        assert!(!q.accepts(1.9981, 3.99, None));
        assert!(q.accepts(1.9981, 2.998, None));
        assert!(q.accepts(0.4995, 1e9, None));
        assert!(!q.accepts(0.4995, 1e9, Some((0.4995, 0.0))));
        assert!(!q.accepts(21.0, -1e9, None));
        assert!(q.accepts(19.0, -1e9, None));
        // rounding: 10 eps of |f|
        let one = Filter { entries: vec![(0.0, 1.0)], upper: 1.0 };
        assert!(one.accepts(1e-20, 1.0 + 8.0 * f64::EPSILON, None));
        assert!(!one.accepts(1e-20, 1.0 + 12.0 * f64::EPSILON, None));
    }
}
