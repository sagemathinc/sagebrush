//! What is kept of the steps, and the interpolants (SPEC.md, "Between the steps").
use crate::step::Stepper;
use crate::{Output, Solution, StepInfo, System};

#[derive(Clone, Debug, PartialEq)]
struct Piece {
    from: f64,
    to: f64,
    /// y at `from`, then the vectors of s, s^2, ...
    poly: Vec<f64>,
}

/// Continuous output: the method's own interpolant of each step.
#[derive(Clone, Debug, PartialEq, Default)]
pub struct Dense {
    pieces: Vec<Piece>,
    end: Vec<f64>,
}

impl Dense {
    /// The interval covered; None if no step was finished.
    pub fn range(&self) -> Option<(f64, f64)> {
        Some((self.pieces.first()?.from, self.pieces.last()?.to))
    }
    /// y(t), the stored values at the ends of the steps; None outside `range` or if t is NaN.
    pub fn eval(&self, t: f64) -> Option<Vec<f64>> {
        let (a, b) = self.range()?;
        if !(t >= a.min(b) && t <= a.max(b)) {
            return None;
        }
        if t == b {
            return Some(self.end.clone());
        }
        let i = self.pieces.partition_point(|p| if b > a { p.to <= t } else { p.to >= t });
        self.pieces.get(i).map(|p| at(&p.poly, self.end.len(), (t - p.from) / (p.to - p.from)))
    }
}

fn at(poly: &[f64], n: usize, s: f64) -> Vec<f64> {
    let mut y = vec![0.0; n];
    for (p, c) in poly.chunks_exact(n).enumerate().rev() {
        for (y, c) in y.iter_mut().zip(c) {
            *y = if p == 0 { c + *y } else { (*y + c) * s };
        }
    }
    y
}

pub(crate) struct Store<'a> {
    plan: &'a Output,
    /// output times already written
    next: usize,
    dir: f64,
    t: Vec<f64>,
    y: Vec<Vec<f64>>,
    steps: Vec<StepInfo>,
    dense: Option<Dense>,
}

impl<'a> Store<'a> {
    pub fn new(plan: &'a Output, dense: bool, dir: f64, t0: f64, y0: &[f64]) -> Self {
        let mut s = Store { plan, next: 0, dir, t: vec![], y: vec![], steps: vec![], dense: dense.then(Dense::default) };
        match plan {
            Output::Steps { .. } => s.push(t0, y0.to_vec()),
            Output::Times(v) => {
                while v.get(s.next) == Some(&t0) {
                    s.push(t0, y0.to_vec());
                    s.next += 1;
                }
            }
            Output::None => {}
        }
        s
    }

    fn push(&mut self, t: f64, y: Vec<f64>) {
        self.t.push(t);
        self.y.push(y);
    }

    /// Whether values between the last step's end and `to` are needed.
    pub fn inside(&self, to: f64) -> bool {
        self.dense.is_some()
            || match self.plan {
                Output::Steps { refine } => *refine > 1,
                Output::Times(v) => v.get(self.next).is_some_and(|t| self.dir * t < self.dir * to),
                Output::None => true,
            }
    }

    /// Records the finished step from s.t to `to`.
    pub fn step<S: System>(&mut self, s: &Stepper<S>, to: f64, error: f64) {
        let n = s.y.len();
        if self.dense.is_none() && matches!(self.plan, Output::None) {
            return;
        }
        let poly = if self.inside(to) { s.poly(to - s.t) } else { vec![] };
        match self.plan {
            Output::Steps { refine } => {
                for i in 1..*refine {
                    let q = i as f64 / *refine as f64;
                    self.push(s.t + q * (to - s.t), at(&poly, n, q));
                }
                self.push(to, s.y1.clone());
            }
            Output::Times(v) => {
                while let Some(&t) = v.get(self.next).filter(|t| self.dir * **t <= self.dir * to) {
                    let y = if t == to { s.y1.clone() } else { at(&poly, n, (t - s.t) / (to - s.t)) };
                    self.push(t, y);
                    self.next += 1;
                }
            }
            Output::None => {}
        }
        if let Some(d) = &mut self.dense {
            d.pieces.push(Piece { from: s.t, to, poly });
            d.end.clone_from(&s.y1);
        }
        self.steps.push(StepInfo { from: s.t, to, error });
    }

    pub fn finish<S: System>(self, s: &Stepper<S>, rtol: f64) -> Solution {
        Solution { t: self.t, y: self.y, t_end: s.t, y_end: s.y.clone(), steps: self.steps, stats: s.stats, mass_doubt: s.p.mass_doubt, rtol, dense: self.dense }
    }
}
