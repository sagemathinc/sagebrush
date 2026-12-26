//! The computed part of the solution: a cubic Hermite interpolant on every step.

/// The step's cubic at s: values into y, slopes into yp (each only as far as it is long).
/// `d` is (y at t0, slope at t0, y at t1, slope at t1).
pub(crate) fn cubic(t0: f64, t1: f64, d: [&[f64]; 4], s: f64, y: Option<&mut [f64]>, yp: Option<&mut [f64]>) {
    let [y0, f0, y1, f1] = d;
    if let Some(y) = y {
        if s == t0 {
            y.iter_mut().zip(y0).for_each(|(o, v)| *o = *v);
        } else if s == t1 {
            y.iter_mut().zip(y1).for_each(|(o, v)| *o = *v);
        } else {
            let h = t1 - t0;
            let x = (s - t0) / h;
            for (i, o) in y.iter_mut().enumerate().take(y0.len()) {
                let (d, p, q) = (y1[i] - y0[i], h * f0[i], h * f1[i]);
                *o = y0[i] + x * (p + x * ((3.0 * d - 2.0 * p - q) + x * (p + q - 2.0 * d)));
            }
        }
    }
    if let Some(yp) = yp {
        if s == t0 {
            yp.iter_mut().zip(f0).for_each(|(o, v)| *o = *v);
        } else if s == t1 {
            yp.iter_mut().zip(f1).for_each(|(o, v)| *o = *v);
        } else {
            let h = t1 - t0;
            let x = (s - t0) / h;
            for (i, o) in yp.iter_mut().enumerate().take(y0.len()) {
                let d = (y1[i] - y0[i]) / h;
                *o = f0[i] + x * (2.0 * (3.0 * d - 2.0 * f0[i] - f1[i]) + x * 3.0 * (f0[i] + f1[i] - 2.0 * d));
            }
        }
    }
}

/// One step as stored. The cubic belongs to [t0, t1]; the step ends at `end`, before t1 only if it was cut.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct StepView<'s> {
    pub t0: f64,
    pub t1: f64,
    pub end: f64,
    pub y0: &'s [f64],
    pub yp0: &'s [f64],
    pub y1: &'s [f64],
    pub yp1: &'s [f64],
}

#[derive(Debug, Clone, PartialEq)]
pub(crate) struct Store {
    pub n: usize,
    /// Where the solution starts: before it, the history.
    pub root: f64,
    /// Where phi is asked for its limit from the left at the root: before a jump declared there, else the root.
    pub phi_end: f64,
    /// Value and slope with which a run started at `end()` but made no step: what lies to the right of the end.
    pub tail: Option<(Vec<f64>, Vec<f64>)>,
    /// (t0, t1, end) of each step; the ends and starts of neighbours are equal.
    pub t: Vec<[f64; 3]>,
    /// y0, yp0, y1, yp1 of each step.
    pub d: Vec<f64>,
}

impl Store {
    pub fn new(n: usize, root: f64) -> Store {
        Store { n, root, phi_end: root, tail: None, t: Vec::new(), d: Vec::new() }
    }
    pub fn end(&self) -> f64 {
        self.t.last().map_or(self.root, |t| t[2])
    }
    pub fn step(&self, i: usize) -> StepView<'_> {
        let n = self.n;
        let d = &self.d[4 * n * i..4 * n * (i + 1)];
        let [t0, t1, end] = self.t[i];
        StepView { t0, t1, end, y0: &d[..n], yp0: &d[n..2 * n], y1: &d[2 * n..3 * n], yp1: &d[3 * n..] }
    }
    pub fn push(&mut self, t: [f64; 3], d: [&[f64]; 4]) {
        self.tail = None;
        self.t.push(t);
        d.iter().for_each(|x| self.d.extend_from_slice(x));
    }
    /// The step that holds s, which lies in [root, end]; `left`: at a mesh point, the step before it.
    /// `hint` is where the last search ended.
    pub fn find(&self, s: f64, left: bool, hint: &mut usize) -> usize {
        let last = self.t.len().saturating_sub(1);
        // (step i is the first one that isn't wholly before s)
        let before = |i: usize| if left { self.t[i][2] < s } else { self.t[i][2] <= s };
        let i = (*hint).min(last);
        let ok = |i: usize| (i == last || !before(i)) && (i == 0 || before(i - 1));
        *hint = if ok(i) {
            i
        } else if i < last && ok(i + 1) {
            i + 1
        } else {
            let (mut lo, mut hi) = (0, last);
            while lo < hi {
                let mid = lo + (hi - lo) / 2;
                if before(mid) { lo = mid + 1 } else { hi = mid }
            }
            lo
        };
        *hint
    }
    pub fn eval(&self, s: f64, left: bool, hint: &mut usize, y: Option<&mut [f64]>, yp: Option<&mut [f64]>) {
        if let Some(tail) = self.tail.as_ref().filter(|_| self.t.is_empty() || (!left && s >= self.end())) {
            if let Some(y) = y { y.iter_mut().zip(&tail.0).for_each(|(o, v)| *o = *v) }
            if let Some(yp) = yp { yp.iter_mut().zip(&tail.1).for_each(|(o, v)| *o = *v) }
            return;
        }
        if self.t.is_empty() {
            return; // (not reached: a solution has a step or a tail)
        }
        let v = self.step(self.find(s, left, hint));
        cubic(v.t0, v.t1, [v.y0, v.yp0, v.y1, v.yp1], s, y, yp);
    }
    /// Drops everything after t, which lies in [root, end].
    pub fn cut(&mut self, t: f64) {
        self.tail = None;
        while self.t.last().is_some_and(|s| s[0] >= t) {
            self.t.pop();
        }
        self.d.truncate(4 * self.n * self.t.len());
        if let Some(s) = self.t.last_mut() {
            s[2] = s[2].min(t);
        }
    }
}
