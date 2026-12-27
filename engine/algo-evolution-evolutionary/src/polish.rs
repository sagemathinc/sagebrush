//! Compass search as an optional last step (Kolda, Lewis, Torczon 2003, Algorithm 3.1).
use crate::ga::{rank, Rank};
use crate::{note, Cancel, Error, Polished, Solution, Stop, BLOCK};

#[derive(Debug, Clone, PartialEq)]
pub struct Polish {
    /// First step relative to u-l, or to max(1, |x_i|) at the start of the polish if a bound is infinite; in (0, 1].
    pub step: f64,
    /// Ends when the relative step is below this; > 0.
    pub tol: f64,
    pub max_evals: u64,
}

impl Default for Polish {
    fn default() -> Self {
        Polish { step: 0.01, tol: 1e-9, max_evals: 100_000 }
    }
}

/// Fills values and violations; returns (evaluations, constraint evaluations).
pub(crate) type Poll<'a> = dyn FnMut(&[f64], &mut [f64], &mut [f64]) -> (u64, u64) + 'a;

impl Polish {
    pub(crate) fn check(&self) -> Result<(), Error> {
        if !(self.step > 0.0 && self.step <= 1.0) {
            return Err(Error::BadOption("polish step"));
        }
        if !(self.tol > 0.0 && self.tol.is_finite()) {
            return Err(Error::BadOption("polish tol"));
        }
        Ok(())
    }

    /// Improves `best` in place, unless the run was cancelled; `integer` is empty or one mark per coordinate.
    pub(crate) fn run(
        &self,
        best: &mut Solution,
        lo: &[f64],
        hi: &[f64],
        integer: &[bool],
        poll: &mut Poll,
        cancel: &mut Cancel,
    ) {
        if best.stops.contains(&Stop::Cancelled) {
            return;
        }
        let n = best.x.len();
        let whole = |i: usize| integer.get(i).copied().unwrap_or(false);
        let unit: Vec<f64> = (0..n)
            .map(|i| {
                let w = hi[i] - lo[i];
                if w.is_finite() {
                    w
                } else {
                    best.x[i].abs().max(1.0)
                }
            })
            .collect();
        let before = best.f;
        let mut used = 0u64;
        let mut h = self.step;
        let mut now: Rank = rank(best.violation, best.f);
        // integer moves that failed at the current point
        let mut failed = vec![0.0f64; n];
        let mut points = Vec::new();
        let block = (BLOCK / n).max(1);
        while h >= self.tol {
            if cancel() {
                note(&mut best.stops, Stop::Cancelled);
                break;
            }
            let mut moves = vec![0.0; n];
            // the trial points: a coordinate and its new value
            let mut tries = Vec::with_capacity(2 * n);
            for i in 0..n {
                let mut step = h * unit[i];
                if whole(i) {
                    step = step.round().max(1.0);
                    if failed[i] == step {
                        continue;
                    }
                }
                moves[i] = step;
                for s in [step, -step] {
                    let v = (best.x[i] + s).max(lo[i]).min(hi[i]);
                    if v.is_finite() && v != best.x[i] {
                        tries.push((i, v));
                    }
                }
            }
            // smaller steps would not move either: a failed integer step comes back only as 1
            if tries.is_empty() {
                break;
            }
            if used.saturating_add(tries.len() as u64) > self.max_evals {
                break;
            }
            let mut better = None;
            let mut cancelled = false;
            for (b, some) in tries.chunks(block).enumerate() {
                if b > 0 && cancel() {
                    cancelled = true;
                    break;
                }
                points.clear();
                points.reserve_exact(some.len() * n);
                for &(i, v) in some {
                    let at = points.len();
                    points.extend_from_slice(&best.x);
                    points[at + i] = v;
                }
                let mut values = vec![f64::NAN; some.len()];
                let mut violations = vec![0.0; some.len()];
                let (evals, constraints) = poll(&points, &mut values, &mut violations);
                used += some.len() as u64;
                best.evals += evals;
                best.constraint_evals += constraints;
                for ((&to, &f), &violation) in some.iter().zip(&values).zip(&violations) {
                    let k = rank(violation, f);
                    if k.before(&now) {
                        now = k;
                        better = Some((to, f, violation));
                    }
                }
            }
            match better {
                Some(((i, v), f, violation)) => {
                    best.x[i] = v;
                    best.violation = violation.max(0.0);
                    best.f = if best.violation > 0.0 { f64::INFINITY } else { f };
                    failed.fill(0.0);
                }
                None if cancelled => {}
                None => {
                    for i in 0..n {
                        if moves[i] > 0.0 && whole(i) {
                            failed[i] = moves[i];
                        }
                    }
                    h *= 0.5;
                }
            }
            if cancelled {
                note(&mut best.stops, Stop::Cancelled);
                break;
            }
        }
        best.polish = Some(Polished { name: "compass search", evals: used, before });
    }
}
