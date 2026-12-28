//! Wynn's epsilon algorithm with QUADPACK's tests. Adapted from QUADPACK's dqelg and SciPy 1.18.1's
//! scipy/integrate/__quadpack.c (dqelg).
const EPS: f64 = f64::EPSILON;
/// The most terms kept.
const LAST: usize = 49;

/// The table for one sequence: its last two lower diagonals.
#[derive(Clone, Debug)]
pub struct Epsilon {
    t: [f64; LAST + 3],
    /// number of terms in the table
    len: usize,
    last3: [f64; 3],
    /// how many estimates were made, counted up to 4
    calls: u8,
}

impl Default for Epsilon {
    fn default() -> Self {
        Self::new()
    }
}

impl Epsilon {
    pub fn new() -> Self {
        Epsilon { t: [0.0; LAST + 3], len: 0, last3: [0.0; 3], calls: 0 }
    }

    /// Puts the next term of the sequence into the table and returns the estimate of the limit and of its absolute
    /// error. The error is f64::MAX until three estimates before it are known (terms 1 to 5), unless three neighbours
    /// in the table agree to the last places. After that (a small error) the next estimates can be worse: stop there.
    pub fn push(&mut self, term: f64) -> (f64, f64) {
        self.append(term);
        if self.len < 3 {
            return (term, f64::MAX);
        }
        self.extrapolate()
    }

    /// Terms in the table: each push adds one, tests for irregular behaviour drop old ones.
    pub fn len(&self) -> usize {
        self.len
    }

    pub fn is_empty(&self) -> bool {
        self.len == 0
    }

    pub(crate) fn append(&mut self, term: f64) {
        if self.len > LAST {
            // only after estimates that ended early at a full table; QUADPACK writes beyond its array here
            self.t.copy_within(1..self.len, 0);
            self.len -= 1;
        }
        self.t[self.len] = term;
        self.len += 1;
    }

    pub(crate) fn extrapolate(&mut self) -> (f64, f64) {
        let t = &mut self.t;
        let start = self.len - 1;
        let mut n = start;
        self.calls = u8::min(self.calls + 1, 4);
        let mut abserr = f64::MAX;
        let mut result = t[n];
        // (a NaN error, from NaN or infinite terms before, says nothing about a finite estimate)
        let least = |e: f64, r: f64| if e.is_nan() && r.is_finite() { f64::MAX } else { f64::max(e, 5.0 * EPS * r.abs()) };
        t[n + 2] = t[n];
        t[n] = f64::MAX;
        let new = n / 2;
        let mut k = n;
        for i in 0..new {
            let (e0, e1, e2) = (t[k - 2], t[k - 1], t[k + 2]);
            let (delta2, delta3) = (e2 - e1, e1 - e0);
            let (err2, err3) = (delta2.abs(), delta3.abs());
            let tol2 = f64::max(e2.abs(), e1.abs()) * EPS;
            let tol3 = f64::max(e1.abs(), e0.abs()) * EPS;
            if !(err2 > tol2 || err3 > tol3) {
                // three equal neighbours: taken as converged; the table stays as it is now
                if (err2 + err3).is_nan() {
                    // that was no estimate
                    self.calls -= 1;
                }
                return (e2, least(err2 + err3, e2));
            }
            let e3 = t[k];
            t[k] = e1;
            let delta1 = e1 - e3;
            let err1 = delta1.abs();
            let tol1 = f64::max(e1.abs(), e3.abs()) * EPS;
            if err1 <= tol1 || err2 <= tol2 || err3 <= tol3 {
                n = 2 * i;
                break;
            }
            let ss = 1.0 / delta1 + 1.0 / delta2 - 1.0 / delta3;
            if !((ss * e1).abs() > 1e-4) {
                n = 2 * i;
                break;
            }
            let e = e1 + 1.0 / ss;
            t[k] = e;
            k -= 2;
            let error = err2 + (e - e2).abs() + err3;
            if !(error > abserr) {
                abserr = error;
                result = e;
            }
        }
        if n == LAST {
            n = LAST - 1;
        }
        // from the diagonals of this step to those of the next
        for i in 0..=new {
            t[2 * i + start % 2] = t[2 * i + 2 + start % 2];
        }
        if n != start {
            t.copy_within(start - n..=start, 0);
        }
        self.len = n + 1;
        let l = &mut self.last3;
        if self.calls < 4 {
            l[self.calls as usize - 1] = result;
            abserr = f64::MAX;
        } else {
            abserr = (result - l[2]).abs() + (result - l[1]).abs() + (result - l[0]).abs();
            *l = [l[1], l[2], result];
        }
        (result, least(abserr, result))
    }
}
