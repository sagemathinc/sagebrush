//! The clean-up: a dual and a primal simplex method for bounded variables, taken in turns until the basis passes the
//! final test.

use crate::work::{Fault, Step, Work, PIVOT, ROUND};
use crate::{Crossover, Error, Reason};
use lp_basis_lu::Entering;

/// Steps without progress before the costs are perturbed (dual), and before the choice goes by the smallest index.
const STALL: usize = 300;
/// Turns of the two methods.
const TURNS: usize = 30;

/// A small pivot is taken only if its values by row and by column differ by at most this part.
const AGREE: f64 = 0.01;
/// Small pivots that are looked at in one place before the method gives up.
const LOOKS: usize = 20;

/// How a simplex method ended.
enum End {
    Done,
    Fail(Reason),
}

/// The leaving variable of the primal method: its slot, the variable, the step and the pivot.
type Leaving = (usize, usize, f64, f64);

impl Work<'_> {
    /// Factors, solves and counts the variables that are infeasible in the primal and in the dual, for the costs `cwork`.
    fn fresh(&mut self) -> Step<(usize, usize)> {
        self.refactor()?;
        self.settle();
        self.solve_primal()?;
        self.solve_dual()?;
        let basic = self.basis.iter().filter(|&&j| self.outside(j as usize) > self.ptol[j as usize]).count();
        let signs = (0..self.n + self.m).filter(|&j| !self.is_basic(j) && self.wrong_sign(j) > self.dtol[j]).count();
        Ok((basic, signs))
    }

    /// A variable that a repair has thrown out of the basis goes to its nearest bound.
    fn settle(&mut self) {
        for j in 0..self.n + self.m {
            if !self.is_basic(j) && !self.at_bound(j) {
                self.x[j] = self.nearest(j);
            }
        }
    }

    pub fn finish(&mut self, input: &[f64]) -> Result<Crossover, Error> {
        let limit = self.opts.max_cleanup.unwrap_or(usize::MAX);
        let mut infeasible = None;
        let mut best: Option<Crossover> = None;
        let mut reason = Reason::Numerical;
        let mut last = false;
        for turn in 0..TURNS {
            self.poll()?;
            self.cwork.copy_from_slice(&self.cost);
            let (basic, signs) = match self.fresh() {
                Ok(v) => v,
                Err(Fault::Stop(e)) => return Err(e),
                Err(Fault::Trouble) if last => break,
                Err(Fault::Trouble) => {
                    // start again from the slacks
                    self.set_basis((self.n..self.n + self.m).map(|j| j as u32).collect());
                    continue;
                }
            };
            let first = *infeasible.get_or_insert(basic + signs);
            match self.result(input, first) {
                Ok((r, true)) => return Ok(r),
                Ok((r, false)) => {
                    let size = |r: &Crossover| r.primal_violation.max(r.dual_violation);
                    if best.as_ref().is_none_or(|b| size(&r) < size(b)) {
                        best = Some(r);
                    }
                }
                Err(Fault::Stop(e)) => return Err(e),
                Err(Fault::Trouble) => {}
            }
            if last {
                break;
            }
            if basic + signs == 0 {
                // fine by the working tolerances, but not by the final test
                if turn > TURNS / 2 {
                    break;
                }
                self.ptol.iter_mut().chain(&mut self.dtol).for_each(|t| *t *= 0.1);
                continue;
            }
            let end = if basic > 0 {
                self.shift_all();
                self.dual(limit, turn)
            } else {
                self.primal(limit, turn)
            };
            match end {
                Ok(End::Done) | Err(Fault::Trouble) => {}
                Ok(End::Fail(r)) => {
                    // one more turn, only to look at the last basis
                    (reason, last) = (r, true);
                }
                Err(Fault::Stop(e)) => return Err(e),
            }
        }
        if let Some(b) = &mut best {
            b.cleanup_pivots = self.cleanup;
        }
        match best {
            Some(b) => Err(Error::NotOptimal { reason, best: Box::new(b) }),
            None => Err(Error::Overflow),
        }
    }

    /// Changes the costs so that no reduced cost has a wrong sign.
    fn shift_all(&mut self) {
        for j in 0..self.n + self.m {
            if !self.is_basic(j) && self.wrong_sign(j) > 0.0 {
                self.cwork[j] -= self.z[j];
                self.z[j] = 0.0;
            }
        }
    }

    /// Moves the costs of the nonbasic variables a little away from the forbidden sign, by amounts that differ.
    fn perturb(&mut self) {
        let mut state = 0x9E37_79B9_7F4A_7C15u64;
        for j in 0..self.n + self.m {
            state ^= state << 13;
            state ^= state >> 7;
            state ^= state << 17;
            if self.is_basic(j) || self.lo[j] == self.up[j] || self.is_free(j) {
                continue;
            }
            let part = 1.0 + (state >> 11) as f64 / (1u64 << 53) as f64;
            let by = part * (50.0 * self.dtol[j] + 5e-6 * self.cwork[j].abs());
            let by = if self.x[j] == self.lo[j] { by } else { -by };
            self.cwork[j] += by;
            self.z[j] += by;
        }
    }

    /// The entry of slot p in a sparse column.
    fn at(e: &Entering, p: usize) -> f64 {
        let a = e.alpha();
        a.idx.iter().zip(&a.val).find(|e| *e.0 as usize == p).map_or(0.0, |e| *e.1)
    }

    /// How far z_j may move while x_i is pushed in the direction s; `None` if j can't enter, or its entry is at most `least`.
    fn room(&self, s: f64, j: usize, least: f64) -> Option<f64> {
        let rate = s * self.row.val[j];
        if self.lo[j] == self.up[j] || rate.abs() <= least {
            None
        } else if self.x[j] == self.lo[j] {
            (rate < 0.0).then_some(self.z[j])
        } else if self.x[j] == self.up[j] {
            (rate > 0.0).then_some(-self.z[j])
        } else {
            Some(0.0)
        }
    }

    /// The dual ratio test: the entering variable among `list` and the step.
    fn entering(&self, s: f64, list: &[u32], least: f64, bland: bool) -> Option<(usize, f64)> {
        let slack = if bland { 0.0 } else { 1.0 };
        let mut longest = f64::INFINITY;
        for &j in list {
            if let Some(r) = self.room(s, j as usize, least) {
                longest = longest.min((r + slack * self.dtol[j as usize]) / self.row.val[j as usize].abs());
            }
        }
        let mut best: Option<(f64, usize, f64)> = None;
        for &j in list {
            let j = j as usize;
            let a = self.row.val[j].abs();
            if let Some(t) = self.room(s, j, least).map(|r| r / a).filter(|&t| t <= longest) {
                let key = if bland { 0.0 } else { a };
                if best.is_none_or(|b| key > b.0 || (key == b.0 && j < b.1)) {
                    best = Some((key, j, t.max(0.0)));
                }
            }
        }
        best.map(|b| (b.1, b.2))
    }

    /// The dual ratio test over the entries that the usual one skips as too small. Without a variable to enter, the program
    /// looks infeasible: the variables whose entries aren't rounding can't bring x_i back to its bound, all together.
    fn entering_small(&mut self, s: f64, p: usize, i: usize, rho: &lp_basis_lu::SparseSolution, bland: bool) -> Step<Result<(usize, f64, Entering), Reason>> {
        let mut dense = vec![0.0; self.m];
        rho.idx.iter().zip(&rho.val).for_each(|(&k, &v)| dense[k as usize] = v);
        let mut list: Vec<u32> = Vec::new();
        let most = self.row.idx.iter().fold(0.0f64, |a, &j| a.max(self.row.val[j as usize].abs()));
        for &j in &self.row.idx {
            // rounding, beside the products that the entry is the sum of, or beside the row
            let (idx, val) = self.column(j as usize);
            let size: f64 = idx.iter().zip(val).map(|(&k, &v)| (dense[k as usize] * v).abs()).sum();
            if self.room(s, j as usize, ROUND * size.max(most)).is_some() {
                list.push(j);
            }
        }
        for _ in 0..LOOKS {
            let reach: f64 = list.iter().map(|&j| self.row.val[j as usize].abs() * (self.up[j as usize] - self.lo[j as usize])).sum();
            if reach < self.outside(i) - self.ptol[i] {
                return Ok(Err(Reason::LooksInfeasible));
            }
            let Some((q, t)) = self.entering(s, &list, 0.0, bland) else { return Ok(Err(Reason::LooksInfeasible)) };
            let e = self.enter(q)?;
            let pivot = Self::at(&e, p);
            if (pivot - self.row.val[q]).abs() <= AGREE * pivot.abs() && pivot != 0.0 {
                return Ok(Ok((q, t, e)));
            }
            list.retain(|&j| j as usize != q);
        }
        Ok(Err(Reason::Numerical))
    }

    /// Dual simplex method with steepest edge weights, Harris' ratio test and cost shifting, from signs that are right.
    fn dual(&mut self, limit: usize, turn: usize) -> Step<End> {
        let mut weight = vec![1.0f64; self.m];
        let mut idle = 0usize;
        let mut perturbed = turn > TURNS / 2;
        let mut is_fresh = true;
        let mut bad = 0usize;
        // looks at fresh factors since the last pivot
        let mut looks = 0usize;
        loop {
            self.poll()?;
            looks += 1;
            if looks > 20 {
                return Err(Fault::Trouble);
            }
            if idle > STALL && !perturbed {
                self.perturb();
                (perturbed, idle) = (true, 0);
            }
            let bland = idle > STALL;
            let mut leave: Option<(f64, usize, usize)> = None;
            for (p, &i) in self.basis.iter().enumerate() {
                let i = i as usize;
                let out = self.outside(i);
                if out > self.ptol[i] {
                    let key = if bland { 0.0 } else { out * out / weight[p] };
                    if leave.is_none_or(|b| key > b.0 || (key == b.0 && i < b.2)) {
                        leave = Some((key, p, i));
                    }
                }
            }
            let Some((_, p, i)) = leave else { return Ok(End::Done) };
            if self.cleanup >= limit {
                return Ok(End::Fail(Reason::PivotLimit));
            }
            let up = self.x[i] < self.lo[i];
            // z_i grows from 0 by s t, z_j by s t alpha_j
            let (s, bound) = if up { (1.0, self.lo[i]) } else { (-1.0, self.up[i]) };
            let rho = self.pivot_row(p)?;
            let most = self.row.idx.iter().fold(0.0f64, |a, &j| a.max(self.row.val[j as usize].abs()));
            let least = if bad > 0 { 1e-3 * most } else { PIVOT * most.max(1.0) };
            let mut small = false;
            let (q, t, e) = match self.entering(s, &self.row.idx, least, bland) {
                Some((q, t)) => (q, t, self.enter(q)?),
                None if is_fresh && bad == 0 => match self.entering_small(s, p, i, &rho, bland)? {
                    Ok(v) => {
                        small = true;
                        v
                    }
                    Err(r) => return Ok(End::Fail(r)),
                },
                None => {
                    self.reset(&mut weight)?;
                    (is_fresh, bad) = (true, 0);
                    continue;
                }
            };
            let pivot = Self::at(&e, p);
            let agree = if small { AGREE } else { 1e-6 };
            let trouble = (pivot - self.row.val[q]).abs() > agree * pivot.abs() || pivot == 0.0;
            let tau = if trouble {
                None
            } else {
                match self.lu.as_mut().map(|lu| lu.ftran_sparse(&rho.idx, &rho.val, self.cancel)) {
                    Some(Ok(v)) => Some(v),
                    Some(Err(lp_basis_lu::Error::Cancelled)) => return Err(Fault::Stop(Error::Cancelled)),
                    _ => None,
                }
            };
            let done = if trouble { Err(Fault::Trouble) } else { self.replace(p, q, &e) };
            let fresh = match done {
                Ok(f) => f,
                Err(Fault::Trouble) if small => return Ok(End::Fail(Reason::Numerical)),
                Err(Fault::Trouble) if bad < 3 => {
                    self.reset(&mut weight)?;
                    (is_fresh, bad) = (true, bad + 1);
                    continue;
                }
                Err(f) => return Err(f),
            };
            (is_fresh, bad, looks) = (false, 0, 0);
            self.cleanup += 1;
            idle = if t > 1e-13 { 0 } else { idle + 1 };
            // the dual; a sign that would be wrong by more than the tolerance is kept by a shift of the cost
            for &j in &self.row.idx {
                let j = j as usize;
                let v = self.z[j] + s * t * self.row.val[j];
                let least = if self.lo[j] == self.up[j] {
                    v
                } else if self.x[j] == self.lo[j] {
                    v.max(-self.dtol[j])
                } else if self.x[j] == self.up[j] {
                    v.min(self.dtol[j])
                } else {
                    v.clamp(-self.dtol[j], self.dtol[j])
                };
                self.cwork[j] += least - v;
                self.z[j] = least;
            }
            self.cwork[q] -= self.z[q];
            self.z[q] = 0.0;
            self.z[i] = s * t;
            // the primal
            let step = (self.x[i] - bound) / pivot;
            let old = weight[p];
            let alpha = e.alpha();
            for (&r, &a) in alpha.idx.iter().zip(&alpha.val) {
                let r = r as usize;
                if r != p {
                    let k = self.basis[r] as usize;
                    self.x[k] -= step * a;
                }
            }
            self.x[q] += step;
            self.x[i] = bound;
            if let Some(tau) = tau {
                let norm = rho.val.iter().map(|v| v * v).sum::<f64>().max(1e-4);
                let mut dense = std::mem::take(&mut self.scratch);
                tau.idx.iter().zip(&tau.val).for_each(|(&r, &v)| dense[r as usize] = v);
                for (&r, &a) in alpha.idx.iter().zip(&alpha.val) {
                    let r = r as usize;
                    let k = a / pivot;
                    weight[r] = (weight[r] - 2.0 * k * dense[r] + k * k * norm).max(1e-4);
                }
                tau.idx.iter().for_each(|&r| dense[r as usize] = 0.0);
                self.scratch = dense;
                weight[p] = (norm / (pivot * pivot)).max(1e-4);
            } else {
                weight[p] = (old / (pivot * pivot)).max(1e-4);
            }
            if fresh || small {
                self.reset(&mut weight)?;
                is_fresh = true;
            }
        }
    }

    /// Fresh factors and solutions for the dual method. Weights belong to a basis, so a repaired one starts again.
    fn reset(&mut self, weight: &mut [f64]) -> Step<()> {
        // `solve_dual` and the slots of the weights stay valid: `refactor` keeps the order of the basis
        if self.refactor()? {
            weight.fill(1.0);
        }
        self.settle();
        self.solve_primal()?;
        self.solve_dual()?;
        for j in 0..self.n + self.m {
            if !self.is_basic(j) && self.wrong_sign(j) > self.dtol[j] {
                self.cwork[j] -= self.z[j];
                self.z[j] = 0.0;
            }
        }
        Ok(())
    }

    /// The step at which x_i, moving at this rate, is `slack` tolerances beyond its bound.
    fn reach(&self, i: usize, rate: f64, slack: f64) -> f64 {
        let room = if rate > 0.0 { self.up[i] - self.x[i] } else { self.x[i] - self.lo[i] };
        (room.max(0.0) + slack * self.ptol[i]) / rate.abs()
    }

    /// The primal ratio test over the entries that the usual one skips as too small. If none of them blocks, the program looks unbounded.
    fn leaving_small(&mut self, q: usize, dir: f64, e: &Entering, bland: bool) -> Step<Result<Leaving, Reason>> {
        let alpha = e.alpha();
        let most = alpha.val.iter().fold(0.0f64, |a, v| a.max(v.abs()));
        let slack = if bland { 0.0 } else { 1.0 };
        let mut list: Vec<(usize, usize, f64)> =
            alpha.idx.iter().zip(&alpha.val).map(|(&p, &a)| (p as usize, self.basis[p as usize] as usize, a)).filter(|e| e.2.abs() > ROUND * most).collect();
        for _ in 0..LOOKS {
            let longest = list.iter().fold(f64::INFINITY, |t, &(_, i, a)| t.min(self.reach(i, -a * dir, slack)));
            let mut best: Option<(f64, Leaving)> = None;
            for &(p, i, a) in &list {
                let t = self.reach(i, -a * dir, 0.0);
                let key = if bland { 0.0 } else { a.abs() };
                if t <= longest && t.is_finite() && best.is_none_or(|b| key > b.0 || (key == b.0 && i < b.1 .1)) {
                    best = Some((key, (p, i, t, a)));
                }
            }
            let Some((_, found)) = best else { return Ok(Err(Reason::LooksUnbounded)) };
            self.pivot_row(found.0)?;
            if (found.3 - self.row.val[q]).abs() <= AGREE * found.3.abs() {
                return Ok(Ok(found));
            }
            list.retain(|e| e.0 != found.0);
        }
        Ok(Err(Reason::Numerical))
    }

    /// Primal simplex method from a basis whose variables are within their bounds.
    fn primal(&mut self, limit: usize, turn: usize) -> Step<End> {
        let total = self.n + self.m;
        let norm: Vec<f64> = (0..total).map(|j| 1.0 + self.column(j).1.iter().map(|v| v * v).sum::<f64>()).collect();
        let mut idle = if turn > TURNS / 2 { STALL + 1 } else { 0 };
        let mut is_fresh = true;
        let mut bad = 0usize;
        // looks at fresh factors since the last pivot
        let mut looks = 0usize;
        loop {
            self.poll()?;
            looks += 1;
            if looks > 20 {
                return Err(Fault::Trouble);
            }
            let bland = idle > STALL;
            let mut enter: Option<(f64, usize)> = None;
            for (j, weight) in norm.iter().enumerate() {
                if self.is_basic(j) {
                    continue;
                }
                let d = self.wrong_sign(j);
                if d > self.dtol[j] {
                    let key = d * d / weight;
                    if enter.is_none_or(|b| key > b.0) {
                        enter = Some((key, j));
                        if bland {
                            break;
                        }
                    }
                }
            }
            let Some((_, q)) = enter else { return Ok(End::Done) };
            if self.cleanup >= limit {
                return Ok(End::Fail(Reason::PivotLimit));
            }
            let dir = if self.z[q] < 0.0 { 1.0 } else { -1.0 };
            let e = self.enter(q)?;
            let alpha = e.alpha();
            let most = alpha.val.iter().fold(0.0f64, |a, v| a.max(v.abs()));
            let least = if bad > 0 { 1e-3 * most } else { PIVOT * most.max(1.0) };
            let slack = if bland { 0.0 } else { 1.0 };
            let limit_of = |i: usize, a: f64, slack: f64| self.reach(i, -a * dir, slack);
            let entries = || alpha.idx.iter().zip(&alpha.val).map(|(&p, &a)| (p as usize, self.basis[p as usize] as usize, a)).filter(|e| e.2.abs() > least);
            let longest = entries().fold(f64::INFINITY, |t, (_, i, a)| t.min(limit_of(i, a, slack)));
            let mut best: Option<(f64, usize, usize, f64, f64)> = None;
            for (p, i, a) in entries() {
                let t = limit_of(i, a, 0.0);
                let key = if bland { 0.0 } else { a.abs() };
                if t <= longest && t.is_finite() && best.is_none_or(|b| key > b.0 || (key == b.0 && i < b.2)) {
                    best = Some((key, p, i, t, a));
                }
            }
            let range = self.up[q] - self.lo[q];
            let change = self.z[q];
            let mut blocked: Option<Leaving> = best.filter(|b| b.3 < range).map(|b| (b.1, b.2, b.3, b.4));
            let mut small = false;
            let endless = blocked.is_none() && range.is_infinite();
            // a variable with a small entry may be the first to leave its bounds all the same
            let way = blocked.map_or(range, |b| b.2);
            let missed = alpha.idx.iter().zip(&alpha.val).any(|(&p, &a)| {
                a.abs() <= least && a.abs() > ROUND * most && self.reach(self.basis[p as usize] as usize, -a * dir, 1.0) < way
            });
            if endless || (missed && bad == 0) {
                if !is_fresh || bad > 0 {
                    self.again()?;
                    (is_fresh, bad) = (true, 0);
                    continue;
                }
                match self.leaving_small(q, dir, &e, bland)? {
                    Ok(v) if v.2 < range => (blocked, small) = (Some(v), true),
                    Err(r) if endless => return Ok(End::Fail(r)),
                    _ => {}
                }
            }
            let step = blocked.map_or(range, |b| b.2);
            let slots: Vec<(usize, f64)> = alpha.idx.iter().zip(&alpha.val).map(|(&p, &a)| (self.basis[p as usize] as usize, a)).collect();
            let mut fresh = false;
            if let Some((p, i, _, a)) = blocked {
                self.pivot_row(p)?;
                let agree = if small { AGREE } else { 1e-6 };
                let done = if (a - self.row.val[q]).abs() > agree * a.abs() { Err(Fault::Trouble) } else { self.replace(p, q, &e) };
                match done {
                    Ok(f) => fresh = f,
                    Err(Fault::Trouble) if endless && small => return Ok(End::Fail(Reason::Numerical)),
                    Err(Fault::Trouble) if bad < 3 => {
                        self.again()?;
                        (is_fresh, bad) = (true, bad + 1);
                        continue;
                    }
                    Err(f) => return Err(f),
                }
                let by = change / a;
                for &j in &self.row.idx {
                    self.z[j as usize] -= by * self.row.val[j as usize];
                }
                self.z[q] = 0.0;
                self.z[i] = -by;
            }
            (is_fresh, bad, looks) = (false, 0, 0);
            self.cleanup += 1;
            idle = if step * change.abs() > 1e-13 { 0 } else { idle + 1 };
            for (i, a) in slots {
                self.x[i] -= a * dir * step;
            }
            match blocked {
                Some((_, i, _, a)) => {
                    self.x[i] = if -a * dir > 0.0 { self.up[i] } else { self.lo[i] };
                    self.x[q] += dir * step;
                }
                None => self.x[q] = if dir > 0.0 { self.up[q] } else { self.lo[q] },
            }
            if fresh || small {
                self.again()?;
                is_fresh = true;
            }
        }
    }

    fn again(&mut self) -> Step<()> {
        if self.refactor()? {
            // the basis was repaired: feasibility is no longer sure, so the caller starts a new turn
            return Err(Fault::Trouble);
        }
        self.solve_primal()?;
        self.solve_dual()?;
        Ok(())
    }
}
