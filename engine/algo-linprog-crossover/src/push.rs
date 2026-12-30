//! The push phases. They keep a pair that is optimal for a program with changed right-hand sides and costs: every
//! variable is within its bounds, and every reduced cost is 0 or belongs to a variable at the bound its sign asks for.

use crate::work::{Fault, Step, Work, PIVOT};
use crate::Error;

/// The share of the tolerance by which a ratio test may overstep a bound to get a larger pivot.
const SLACK: f64 = 0.1;

impl Work<'_> {
    /// Nonbasic and strictly between its bounds, or free.
    fn primal_left(&self, j: usize) -> bool {
        !self.is_basic(j) && !self.at_bound(j)
    }

    /// Both phases. A repaired basis can bring new variables to push, hence the rounds.
    pub fn push_all(&mut self) -> Result<(), Error> {
        for round in 0..4 {
            let total = self.n + self.m;
            let gap = |s: &Self, j: usize| (s.x[j] - s.lo[j]).min(s.up[j] - s.x[j]) * s.scale[j];
            // free variables first, then those nearest to a bound
            let mut list: Vec<(bool, f64, u32)> = (0..total)
                .filter(|&j| self.primal_left(j) && (round == 0 || !self.is_free(j) || self.x[j] != 0.0))
                .map(|j| (!self.is_free(j), gap(self, j), j as u32))
                .collect();
            list.sort_unstable_by(|a, b| a.0.cmp(&b.0).then(a.1.total_cmp(&b.1)).then(a.2.cmp(&b.2)));
            let mut done = list.is_empty();
            for (_, _, j) in list {
                let j = j as usize;
                if self.primal_left(j) {
                    self.primal_pushes += 1;
                    self.retry(j, Self::primal_push)?;
                }
            }
            let mut list: Vec<(f64, u32)> =
                self.basis.iter().map(|&j| ((self.z[j as usize] / self.scale[j as usize]).abs(), j)).filter(|e| e.0 != 0.0).collect();
            list.sort_unstable_by(|a, b| a.0.total_cmp(&b.0).then(a.1.cmp(&b.1)));
            done &= list.is_empty();
            for (_, i) in list {
                let i = i as usize;
                if self.is_basic(i) && self.z[i] != 0.0 {
                    self.dual_pushes += 1;
                    self.retry(i, Self::dual_push)?;
                }
            }
            if done {
                break;
            }
        }
        // what rounding has left over is moved by force; the clean-up sees the difference
        for j in 0..self.n + self.m {
            if self.primal_left(j) {
                self.x[j] = self.nearest(j);
            }
        }
        Ok(())
    }

    /// Makes a push; after a failure once more with fresh factors. A second failure leaves the variable as it is.
    fn retry(&mut self, j: usize, push: fn(&mut Self, usize) -> Step<()>) -> Result<(), Error> {
        for _ in 0..2 {
            self.poll()?;
            match push(self, j) {
                Ok(()) => return Ok(()),
                Err(Fault::Stop(e)) => return Err(e),
                Err(Fault::Trouble) => {
                    self.refactor()?;
                }
            }
        }
        Ok(())
    }

    /// Moves the nonbasic variable j to a bound. A basic variable that reaches a bound first takes its place.
    /// A free variable moves until something blocks it; if nothing does in either direction, it goes to 0.
    fn primal_push(&mut self, j: usize) -> Step<()> {
        if !self.primal_left(j) {
            return Ok(());
        }
        let e = self.enter(j)?;
        let alpha = e.alpha();
        let most = alpha.val.iter().fold(0.0f64, |a, v| a.max(v.abs()));
        let least = PIVOT * most.max(1.0);
        let free = self.is_free(j);
        let (x, target) = (self.x[j], self.nearest(j));
        let first = if target > x || (free && x == 0.0) { 1.0 } else { -1.0 };
        let mut chosen = None;
        let mut dir = first;
        for d in if free { vec![first, -first] } else { vec![first] } {
            // the longest step that oversteps no bound by more than the slack
            let limit = |i: usize, a: f64, slack: f64| {
                let rate = -a * d;
                let room = if self.z[i] != 0.0 {
                    // x_i has to stay where it is
                    0.0
                } else if rate > 0.0 {
                    self.up[i] - self.x[i]
                } else {
                    self.x[i] - self.lo[i]
                };
                (room + slack * self.ptol[i]) / rate.abs()
            };
            let entries = || alpha.idx.iter().zip(&alpha.val).map(|(&p, &a)| (p as usize, self.basis[p as usize] as usize, a)).filter(|e| e.2.abs() > least);
            let longest = entries().fold(f64::INFINITY, |t, (_, i, a)| t.min(limit(i, a, SLACK)));
            let mut best: Option<(f64, usize, usize, f64)> = None;
            for (p, i, a) in entries() {
                let t = limit(i, a, 0.0);
                if t <= longest && t.is_finite() && best.is_none_or(|b| a.abs() > b.0 || (a.abs() == b.0 && i < b.2)) {
                    best = Some((a.abs(), p, i, t.max(0.0)));
                }
            }
            if best.is_some() {
                (chosen, dir) = (best, d);
                break;
            }
        }
        let full = if free && chosen.is_some() { f64::INFINITY } else { (target - x).abs() };
        let blocked = chosen.filter(|b| b.3 < full);
        let step = blocked.map_or(full, |b| b.3);
        // the basis first: if the exchange fails, nothing has moved
        let mut fresh = false;
        let slots: Vec<(usize, f64)> = alpha.idx.iter().zip(&alpha.val).map(|(&p, &a)| (self.basis[p as usize] as usize, a)).collect();
        if let Some((_, p, _, _)) = blocked {
            fresh = self.replace(p, j, &e)?;
            self.primal_pivots += 1;
        }
        for (i, a) in slots {
            if self.z[i] == 0.0 {
                self.x[i] = (self.x[i] - a * dir * step).max(self.lo[i]).min(self.up[i]);
            }
        }
        if let Some((_, _, i, _)) = blocked {
            // to the bound that blocked; with z_i != 0 it is there already
            let a = alpha.idx.iter().zip(&alpha.val).find(|e| self.slot[j] == *e.0).map_or(0.0, |e| *e.1);
            if self.z[i] == 0.0 {
                self.x[i] = if -a * dir > 0.0 { self.up[i] } else { self.lo[i] };
            }
            self.x[j] = (x + dir * step).max(self.lo[j]).min(self.up[j]);
        } else {
            self.x[j] = target;
        }
        if fresh {
            self.refactor()?;
        }
        Ok(())
    }

    /// Brings the reduced cost of the basic variable i to 0. A nonbasic variable whose reduced cost would get the wrong
    /// sign first takes its place; x_i is at a bound and stays there.
    fn dual_push(&mut self, i: usize) -> Step<()> {
        if !self.is_basic(i) || self.z[i] == 0.0 {
            return Ok(());
        }
        let p = self.slot[i] as usize;
        self.pivot_row(p)?;
        let sign = self.z[i].signum();
        let full = self.z[i].abs();
        let most = self.row.idx.iter().fold(0.0f64, |a, &j| a.max(self.row.val[j as usize].abs()));
        let least = PIVOT * most.max(1.0);
        // z_j becomes z_j - sign t alpha_j
        let limit = |j: usize, slack: f64| {
            let rate = -sign * self.row.val[j];
            if self.lo[j] == self.up[j] || rate.abs() <= least {
                return f64::INFINITY;
            }
            let room = if self.x[j] == self.lo[j] {
                if rate > 0.0 {
                    return f64::INFINITY;
                }
                self.z[j]
            } else if self.x[j] == self.up[j] {
                if rate < 0.0 {
                    return f64::INFINITY;
                }
                -self.z[j]
            } else {
                0.0
            };
            (room + slack * self.dtol[j]) / rate.abs()
        };
        let longest = self.row.idx.iter().fold(f64::INFINITY, |t, &j| t.min(limit(j as usize, SLACK)));
        let mut best: Option<(f64, usize, f64)> = None;
        for &j in &self.row.idx {
            let j = j as usize;
            let t = limit(j, 0.0);
            let a = self.row.val[j].abs();
            if t <= longest && t.is_finite() && best.is_none_or(|b| a > b.0 || (a == b.0 && j < b.1)) {
                best = Some((a, j, t.max(0.0)));
            }
        }
        let blocked = best.filter(|b| b.2 < full);
        let step = blocked.map_or(full, |b| b.2);
        let mut fresh = false;
        if let Some((_, q, _)) = blocked {
            let e = self.enter(q)?;
            let a = e.alpha();
            let there = a.idx.iter().zip(&a.val).find(|e| *e.0 as usize == p).map_or(0.0, |e| *e.1);
            if (there - self.row.val[q]).abs() > 1e-6 * there.abs() {
                return Err(Fault::Trouble);
            }
            fresh = self.replace(p, q, &e)?;
            self.dual_pivots += 1;
        }
        for &j in &self.row.idx {
            let j = j as usize;
            if self.z[j] == 0.0 && self.row.val[j] == 0.0 {
                continue;
            }
            let v = self.z[j] - sign * step * self.row.val[j];
            // a sign that rounding or a skipped small pivot has spoilt becomes 0
            self.z[j] = if self.lo[j] == self.up[j] {
                v
            } else if self.x[j] == self.lo[j] {
                v.max(0.0)
            } else if self.x[j] == self.up[j] {
                v.min(0.0)
            } else {
                0.0
            };
        }
        match blocked {
            Some((_, q, _)) => {
                self.z[q] = 0.0;
                self.z[i] = sign * (full - step);
            }
            None => self.z[i] = 0.0,
        }
        if fresh {
            self.refactor()?;
        }
        Ok(())
    }
}
