//! The active set iteration, in scaled variables: first in working precision, then (`finish`) with the point held in
//! double-double, so that a small but real decrease is told from rounding.

use crate::certificate::{NEARBY, ROW, SIGNS};
use crate::dw::Dw;
use crate::factor::{Core, Insert};
use crate::matrix::{Point, Scaled};
use crate::num::{ldexp, length, EPS};
use crate::{poll, Cancel, Error};

/// Newton steps on the free variables between two changes of the free set.
const POLISH: usize = 3;
/// The gradients of the free variables are refined to this part of their terms: one that is larger comes back in every column that
/// depends on the free ones.
const FINE: f64 = SIGNS / 1024.0;
/// x_j is known to about this much times S / ||a_j||, S = ||b|| + sum ||a_k|| |x_k|. A row with right side 0 whose terms are all smaller
/// may be empty in exact arithmetic. This only says what is tried: the certificate doesn't know it.
const FLOOR: f64 = 1.0 / (1u128 << 90) as f64;
/// Entries of w below this part of the largest one are set to 0.
const NOTHING: f64 = 1.0 / (1u128 << 95) as f64;
/// A gradient between SIGNS and NEARBY may be rounding of the data. Its variable is freed only if this part of its column, in
/// norm, is independent of the free ones: else the last digits of the data would send x far away.
const APART: f64 = 1.0 / (1u64 << 20) as f64;
/// Without a limit of the caller's, `finish` ends after 10 n changes in a row that lower the objective by less than this part of it
/// altogether: with very heavy rows, changes that gain only rounding can follow each other without end.
const IDLE: f64 = 1.0 / (1u64 << 40) as f64;
/// Refinement steps of the pair (x, w) at the end.
const REFINE: usize = 20;

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Place {
    Lower,
    Upper,
    /// Strictly inside the box but not in the factorisation (start value 0, or a dependent column).
    Inside,
    Free,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum End {
    /// Nothing left that improves.
    Finished,
    Limit,
    Storage,
}

pub struct Run<'a> {
    pub a: &'a Scaled,
    pub b: &'a [f64],
    pub lo: &'a [f64],
    pub hi: &'a [f64],
    pub bnorm: f64,
    /// The caller's limit on freed variables. None: no limit while the objective falls (`IDLE`).
    pub limit: Option<usize>,
    pub x: Vec<f64>,
    /// The point is x + low; low is 0 until `finish`.
    pub low: Vec<f64>,
    pub place: Vec<Place>,
    pub free: Vec<usize>,
    pub freed: usize,
    pub dropped: usize,
    /// Set by `finish`: the vector w of the certificate.
    pub dual: Option<Vec<Dw>>,
    /// The factorisation before the first drop of this change is kept.
    pub kept: bool,
}

struct Saved {
    x: Vec<f64>,
    low: Vec<f64>,
    place: Vec<Place>,
    free: Vec<usize>,
    dropped: usize,
}

/// The largest `change` of any column, A'w, and sum_i |a_ij w_i|.
type Signs = (f64, Vec<f64>, Vec<f64>);

impl Run<'_> {
    fn position(&self, j: usize) -> Place {
        let (x, d) = (self.x[j], self.low[j]);
        if x < self.lo[j] || (x == self.lo[j] && d <= 0.0) {
            Place::Lower
        } else if x > self.hi[j] || (x == self.hi[j] && d >= 0.0) {
            Place::Upper
        } else {
            Place::Inside
        }
    }

    /// The admissible descent of a non-free variable per unit of column norm (0: none).
    fn gain(&self, j: usize, c: f64) -> f64 {
        let size = self.a.norm[j];
        let c = if size > 0.0 && self.lo[j] < self.hi[j] { c / size } else { 0.0 };
        match self.place[j] {
            Place::Lower => c.max(0.0),
            Place::Upper => (-c).max(0.0),
            Place::Inside => c.abs(),
            Place::Free => 0.0,
        }
    }

    /// The KKT violation of w at j over sum_i |a_ij w_i| = `terms`, given c = a_j'w.
    pub fn change(&self, j: usize, c: f64, terms: f64) -> f64 {
        let bad = if self.place[j] == Place::Free { c.abs() } else { self.gain(j, c) * self.a.norm[j] };
        if bad == 0.0 { 0.0 } else { bad / terms }
    }

    /// The non-free variable with the largest admissible descent, in the caller's units, among those with a gradient above `clear`;
    /// smallest index on ties. It is Lawson and Hanson's choice, and decides which minimiser is found where there are several.
    fn best(&self, c: &[f64], clear: &[f64], rejected: &[bool]) -> Option<usize> {
        let top = self.a.exp.iter().copied().max().unwrap_or(0);
        let mut best = (-1.0, None); // (beside a far larger column a descent may underflow to 0: still one)
        for j in 0..self.x.len() {
            let g = self.gain(j, c[j]);
            if g > 0.0 && !rejected[j] && c[j].abs() > clear[j] {
                let g = ldexp(c[j].abs(), self.a.exp[j] - top);
                if g > best.0 {
                    best = (g, Some(j));
                }
            }
        }
        best.1
    }

    pub fn solve(&mut self, core: &mut dyn Core, cancel: Cancel) -> Result<End, Error> {
        match self.coarse(core, cancel)? {
            End::Finished => self.finish(core, cancel),
            end => Ok(end),
        }
    }

    /// Working precision, down to gradients of the size of its rounding.
    fn coarse(&mut self, core: &mut dyn Core, cancel: Cancel) -> Result<End, Error> {
        let most = self.limit.unwrap_or(10 * self.x.len());
        let budget = most - most / 3; // then `finish` takes over, whose decreases are certain
        let mut rejected = vec![false; self.x.len()];
        let (mut c, mut p) = (Vec::new(), Vec::new());
        core.sync(&self.x);
        let mut level = None; // of the projected residual, once that is in use
        'point: loop {
            core.descent(&mut c);
            core.mark();
            let terms: f64 = self.x.iter().zip(&self.a.norm).map(|(x, a)| x.abs() * a).sum();
            let floor: Vec<f64> = self.a.norm.iter().map(|a| 4.0 * EPS * level.unwrap_or(self.bnorm + terms) * a).collect();
            loop {
                poll(cancel)?;
                let Some(j) = self.best(&c, &floor, &rejected) else {
                    if level.is_none() {
                        level = core.project();
                        if level.is_some() {
                            rejected.fill(false);
                            continue 'point;
                        }
                    }
                    return Ok(End::Finished);
                };
                if self.freed >= budget {
                    return Ok(End::Finished);
                }
                rejected[j] = true;
                match core.insert(j, &self.free) {
                    Insert::Dependent => continue,
                    Insert::Storage => return Ok(End::Storage),
                    Insert::Done => (),
                }
                let old = self.save();
                self.free.push(j);
                self.place[j] = Place::Free;
                self.descend(core, &mut p, false, cancel)?;
                let d: Vec<f64> = self.x.iter().zip(&old.x).map(|(a, b)| a - b).collect();
                let next = level.and_then(|_| core.project());
                if core.change(&d) < 0.0 {
                    level = next;
                    self.freed += 1;
                    rejected.fill(false);
                    continue 'point;
                }
                self.undo(old, core, cancel)?;
                core.sync(&self.x);
            }
        }
    }

    /// The same iteration on x + low, with residuals in double-double and no tolerance that depends on m or on heavy rows.
    /// A change is kept only if it lowers the objective, evaluated in double-double. Ends when `settle` gives a vector w
    /// that passes the certificate, when every row of the residual is rounding, or when nothing improves any more.
    fn finish(&mut self, core: &mut dyn Core, cancel: Cancel) -> Result<End, Error> {
        let n = self.x.len();
        let unit = self.unit();
        let mut rejected = vec![false; n];
        let mut p = Vec::new();
        let (mut polished, mut fresh) = (0, false);
        // the variables freed, and the residual's norm, when the objective last fell by a part of itself
        let (mut mark, mut level) = (0, f64::INFINITY);
        let mut now = self.a.point(self.b, &self.x, &self.low, cancel)?;
        'point: loop {
            poll(cancel)?;
            // Every |r_i| within eps/2 of the terms of its row, as after rounding b: then no variable is freed any more.
            let height = length(&now.w);
            if height < level * (1.0 - 0.5 * IDLE) {
                (mark, level) = (if level.is_finite() { self.freed } else { 0 }, height);
            }
            let noise = now.w.iter().zip(&now.t).all(|(w, t)| w.abs() <= 0.125 * ROW * t);
            // A look in working precision; a gradient that this precision can't tell from 0 waits for `settle`.
            let mut c = self.a.transposed(&now.w);
            let mut terms = self.a.absolute(&now.w);
            let mut clear: Vec<f64> = terms.iter().map(|v| v * 2f64.powi(-44)).collect();
            let mut settled = noise;
            loop {
                poll(cancel)?;
                let next = if settled && noise { None } else { self.best(&c, &clear, &rejected) };
                let Some(j) = next else {
                    if settled && !noise {
                        // No change is left. A new factorisation may still make the pair (x, w) converge.
                        if fresh || self.free.is_empty() {
                            return Ok(End::Finished);
                        }
                        fresh = true;
                        self.rebuild(core, cancel)?;
                        continue 'point;
                    }
                    let Some((w, (change, exact, sizes))) = self.settle(core, &mut now, &unit, cancel)? else {
                        (polished, fresh) = (0, false);
                        rejected.fill(false);
                        continue 'point; // a variable met its bound
                    };
                    let close = now.r.iter().zip(&w).zip(&now.t).all(|((r, w), t)| r.minus(*w).abs() <= 0.5 * ROW * t);
                    if change <= 0.5 * SIGNS && close {
                        self.dual = Some(w);
                        return Ok(End::Finished);
                    }
                    if noise {
                        self.dual = Some(vec![Dw::default(); w.len()]);
                        return Ok(End::Finished);
                    }
                    self.dual = Some(w);
                    settled = true;
                    c = exact;
                    clear = sizes.iter().map(|t| 0.5 * SIGNS * t).collect();
                    terms = sizes;
                    continue;
                };
                let worst = self.free.iter().fold(0.0f64, |t, &j| t.max((c[j] / self.a.norm[j]).abs()));
                if !settled && polished < POLISH && worst > 0.1 * self.gain(j, c[j]) {
                    polished += 1;
                    let old = self.save();
                    core.note(&now.w, &c);
                    if let Some(new) = self.descend(core, &mut p, true, cancel)? {
                        if new.minus(&now) <= new.rounding(n) {
                            now = new;
                        } else {
                            self.undo(old, core, cancel)?;
                            polished = POLISH;
                        }
                    }
                    continue 'point;
                }
                if self.freed >= self.limit.unwrap_or(mark + 10 * n) {
                    return Ok(End::Limit);
                }
                rejected[j] = true;
                match core.insert(j, &self.free) {
                    Insert::Dependent => continue,
                    Insert::Storage => return Ok(End::Storage),
                    Insert::Done => (),
                }
                let last = core.triangle().col.last().map_or(0.0, |r| r[r.len() - 1].abs());
                if self.change(j, c[j], terms[j]) <= 0.5 * NEARBY && last <= APART * self.a.norm[j] {
                    core.remove(self.free.len());
                    continue;
                }
                let old = self.save();
                self.free.push(j);
                self.place[j] = Place::Free;
                core.note(&now.w, &c);
                let mut new = self.descend(core, &mut p, true, cancel)?;
                // With nearly dependent columns this may miss the minimum by more than there is to gain.
                for _ in 0..POLISH {
                    let Some(at) = &new else { break };
                    if self.free.is_empty() || at.minus(&now) < 0.0 {
                        break;
                    }
                    let next = self.sharpen(core, at, &mut p, cancel)?;
                    let better = next.minus(at) < 0.0;
                    new = Some(next);
                    if !better {
                        break;
                    }
                }
                if let Some(new) = new {
                    let change = new.minus(&now);
                    // Where crossing the whole box is only rounding, x_j goes to the end its gradient asks for.
                    let crossed = matches!(self.place[j], Place::Lower | Place::Upper) && self.place[j] != old.place[j];
                    if change < 0.0 || (crossed && change <= new.rounding(n)) {
                        now = new;
                        self.freed += 1;
                        rejected.fill(false);
                        (polished, fresh) = (0, false);
                        continue 'point;
                    }
                }
                self.undo(old, core, cancel)?;
            }
        }
    }

    /// sum_j |a_ij| / ||a_j|| for the rows whose right side is 0; a row with a right side of its own has terms that count.
    fn unit(&self) -> Vec<f64> {
        self.a.row_sizes(1.0).iter().zip(self.b).map(|(q, b)| if *b == 0.0 { *q } else { 0.0 }).collect()
    }

    /// Where x_j is 0 in exact arithmetic the computed one is rounding, which is all there is in a row that is empty but for such terms: it
    /// can't be met to a part of its own terms. In rows that fail |r_i - w_i| <= `part` ROW t_i and may be such rows, the free x_j are
    /// set to 0, and w_i where nothing is left. Kept only if fewer rows fail then, by the same measure.
    fn empty_rows(&mut self, now: &Point, w: &[Dw], unit: &[f64], part: f64, cancel: Cancel) -> Result<Option<(Point, Vec<Dw>)>, Error> {
        let fails = |at: &Point, w: &[Dw]| -> Vec<bool> { at.r.iter().zip(w).zip(&at.t).map(|((r, w), t)| r.minus(*w).abs() > part * ROW * t).collect() };
        let all = self.size();
        let mut open = fails(now, w);
        let before = open.iter().filter(|o| **o).count();
        open.iter_mut().zip(now.t.iter().zip(unit)).for_each(|(o, (t, q))| *o &= *t <= FLOOR * all * q);
        if !open.contains(&true) {
            return Ok(None);
        }
        let old = (self.x.clone(), self.low.clone());
        for &j in &self.free {
            if self.x[j] != 0.0 && self.lo[j] <= 0.0 && self.hi[j] >= 0.0 && self.a.meets(j, &open) {
                (self.x[j], self.low[j]) = (0.0, 0.0);
            }
        }
        let next = self.a.point(self.b, &self.x, &self.low, cancel)?;
        let v: Vec<Dw> = w.iter().zip(&next.t).map(|(w, t)| if *t == 0.0 { Dw::default() } else { *w }).collect();
        if fails(&next, &v).iter().filter(|o| **o).count() < before {
            return Ok(Some((next, v)));
        }
        (self.x, self.low) = old;
        Ok(None)
    }

    /// S = ||b|| + sum_j ||a_j|| |x_j|
    fn size(&self) -> f64 {
        self.bnorm + self.x.iter().zip(&self.a.norm).map(|(x, a)| x.abs() * a).sum::<f64>()
    }

    /// How far `settle` refines each row: to the rounding of x, or of 0 in a row that may be empty.
    fn allowed(&self, now: &Point, unit: &[f64]) -> Vec<f64> {
        let all = self.size();
        now.t.iter().zip(unit).map(|(t, q)| ROW * t + FLOOR * all * q + f64::MIN_POSITIVE).collect()
    }

    /// Refines x + low and a dual vector w together: w + A x = b, A_F'w = 0 (Demmel, Hida, Li, Riedy, Algorithm 1), until x and w
    /// agree in every row to rounding and the gradients of the free variables are the rounding of w, or no
    /// progress is made. Returns w and its `signs`; None if a variable met its bound (then the free set has changed).
    /// w is known to twice the working precision relative to itself, which b - A (x + low) is not.
    fn settle(&mut self, core: &mut dyn Core, now: &mut Point, unit: &[f64], cancel: Cancel) -> Result<Option<(Vec<Dw>, Signs)>, Error> {
        let mut w = now.r.clone();
        let (mut last, mut slow, mut settled) = (f64::INFINITY, 0, 0);
        for _ in 0..REFINE {
            if self.free.is_empty() {
                break;
            }
            let (mut t, mut wrong) = (Vec::with_capacity(self.free.len()), 0.0f64);
            for &j in &self.free {
                poll(cancel)?;
                let (c, _, size) = self.a.col_dot_dd(j, &w);
                t.push(-c.to_f64());
                wrong = wrong.max(self.change(j, c.to_f64(), size));
            }
            let mut f: Vec<f64> = now.r.iter().zip(&w).map(|(r, w)| r.minus(*w)).collect();
            let rows = f.iter().zip(&self.allowed(now, unit)).fold(0.0f64, |s, (f, t)| if *f == 0.0 { s } else { s.max(f.abs() / (0.25 * t)) });
            let far = rows.max(wrong / FINE);
            if far <= 1.0 {
                break;
            }
            slow += (far > 0.5 * last) as usize;
            if far.is_nan() || slow > 2 {
                break;
            }
            last = far.min(last);
            // Some steps after they agree only w goes on: the rounding of r would come back in its small entries.
            let agree = rows <= 1.0 && settled > 2;
            settled += (rows <= 1.0) as usize;
            if agree {
                f.fill(0.0);
            }
            let (dx, dw) = core.refine(&self.free, &f, &t);
            if dx.iter().chain(&dw).any(|v| !v.is_finite()) {
                break;
            }
            if !agree {
                let hit = self.advance(core, &dx, true, cancel)?;
                *now = self.a.point(self.b, &self.x, &self.low, cancel)?;
                if hit {
                    return Ok(None);
                }
            }
            w.iter_mut().zip(&dw).for_each(|(w, d)| *w = w.add_f(*d));
        }
        // Where the exact entry is 0, w has its rounding instead: nothing beside the others, everything in a column that meets only
        // such rows. If 0 there makes the signs of A'w better, it is 0. (The certificate compares w with the residual.)
        if let Some((next, v)) = self.empty_rows(now, &w, unit, 0.5, cancel)? {
            (*now, w) = (next, v);
        }
        let first = self.signs(&w, cancel)?;
        if first.0 > 0.5 * SIGNS {
            let top = w.iter().fold(0.0f64, |s, w| s.max(w.hi.abs()));
            let mut v = w.clone();
            for (v, t) in v.iter_mut().zip(&now.t) {
                if v.hi.abs() <= NOTHING * top && v.hi.abs() <= 0.25 * ROW * t {
                    *v = Dw::default();
                }
            }
            let second = self.signs(&v, cancel)?;
            if second.0 < first.0 {
                return Ok(Some((v, second)));
            }
        }
        Ok(Some((w, first)))
    }

    fn signs(&self, w: &[Dw], cancel: Cancel) -> Result<Signs, Error> {
        let n = self.x.len();
        let (mut most, mut c, mut sizes) = (0.0f64, Vec::with_capacity(n), Vec::with_capacity(n));
        for j in 0..n {
            poll(cancel)?;
            let (v, _, size) = self.a.col_dot_dd(j, w);
            c.push(v.to_f64());
            sizes.push(size);
            most = most.max(self.change(j, c[j], size));
        }
        Ok((most, c, sizes))
    }

    fn save(&mut self) -> Saved {
        self.kept = false;
        Saved { x: self.x.clone(), low: self.low.clone(), place: self.place.clone(), free: self.free.clone(), dropped: self.dropped }
    }

    /// Back to a saved state from one reached by adding at most one free variable, then `descend`.
    fn undo(&mut self, old: Saved, core: &mut dyn Core, cancel: Cancel) -> Result<(), Error> {
        let intact = self.dropped == old.dropped;
        let extra = self.free.len() > old.free.len();
        (self.x, self.low, self.place, self.free, self.dropped) = (old.x, old.low, old.place, old.free, old.dropped);
        if !intact {
            return if self.kept && core.restore(self.free.len()) { Ok(()) } else { self.rebuild(core, cancel) };
        }
        if extra {
            core.remove(self.free.len());
        }
        Ok(())
    }

    /// Factor the present free columns again; a column that is now dependent stays where it is, not free.
    fn rebuild(&mut self, core: &mut dyn Core, cancel: Cancel) -> Result<(), Error> {
        core.clear();
        for j in std::mem::take(&mut self.free) {
            poll(cancel)?;
            if core.insert(j, &self.free) == Insert::Done {
                self.free.push(j);
            } else {
                self.place[j] = self.position(j);
            }
        }
        Ok(())
    }

    /// Move to the minimiser over the free variables, dropping those that meet a bound on the way. The core has the present
    /// point and is left at the new one. `fine`: x is kept in two words, the residuals are formed in double-double, and
    /// the new point is returned if there was a step.
    fn descend(&mut self, core: &mut dyn Core, p: &mut Vec<f64>, fine: bool, cancel: Cancel) -> Result<Option<Point>, Error> {
        let mut last: Option<Point> = None;
        while !self.free.is_empty() {
            poll(cancel)?;
            core.step(&self.free, p);
            if p.iter().any(|v| !v.is_finite()) {
                if fine {
                    last = Some(self.a.point(self.b, &self.x, &self.low, cancel)?);
                }
                break; // (a feasible point; the caller compares the objective)
            }
            let old = fine.then(|| (self.x.clone(), self.low.clone()));
            let hit = self.advance(core, p, fine, cancel)?;
            if let Some((x, low)) = old {
                if hit {
                    // (relative to the step, working precision is enough on the way)
                    let d: Vec<f64> = (0..x.len()).map(|j| (self.x[j] - x[j]) + (self.low[j] - low[j])).collect();
                    core.shift(&d);
                }
                if !hit || self.free.is_empty() {
                    last = Some(self.a.point(self.b, &self.x, &self.low, cancel)?);
                }
            } else {
                core.sync(&self.x);
            }
            if !hit {
                break;
            }
        }
        Ok(last)
    }

    /// A step of the free variables from the point `at` by their gradients in double-double: Q'w in `descend` has the rounding of Q.
    fn sharpen(&mut self, core: &mut dyn Core, at: &Point, p: &mut Vec<f64>, cancel: Cancel) -> Result<Point, Error> {
        let mut t = Vec::with_capacity(self.free.len());
        for &j in &self.free {
            poll(cancel)?;
            t.push(-self.a.col_dot_dd(j, &at.r).0.to_f64());
        }
        let (dx, _) = core.refine(&self.free, &vec![0.0; self.a.m], &t);
        let hit = dx.iter().all(|v| v.is_finite()) && self.advance(core, &dx, true, cancel)?;
        let next = self.a.point(self.b, &self.x, &self.low, cancel)?;
        if hit {
            core.note(&next.w, &self.a.transposed(&next.w));
            return Ok(self.descend(core, p, true, cancel)?.unwrap_or(next));
        }
        Ok(next)
    }

    /// x_F += s p with the largest s <= 1 that keeps the bounds; variables on a bound leave the free set (then the answer is true).
    fn advance(&mut self, core: &mut dyn Core, p: &[f64], fine: bool, cancel: Cancel) -> Result<bool, Error> {
        let reach: Vec<f64> = self
            .free
            .iter()
            .zip(p.iter())
            .map(|(&j, &d)| {
                let (x, low) = (self.x[j], self.low[j]);
                let end = Dw { hi: x, lo: low }.add_f(d);
                if d > 0.0 && end.hi >= self.hi[j] {
                    ((self.hi[j] - x) - low) / d
                } else if d < 0.0 && end.hi <= self.lo[j] {
                    ((self.lo[j] - x) - low) / d
                } else {
                    f64::INFINITY
                }
            })
            .collect();
        let step = reach.iter().fold(1.0f64, |a, &b| a.min(b)).max(0.0);
        for (k, &j) in self.free.iter().enumerate() {
            let to = if p[k] > 0.0 { self.hi[j] } else { self.lo[j] };
            let v = Dw { hi: self.x[j], lo: self.low[j] }.add_f(step * p[k]);
            (self.x[j], self.low[j]) = if reach[k] <= step {
                (to, 0.0)
            } else if v.hi > self.hi[j] {
                (self.hi[j], 0.0)
            } else if v.hi < self.lo[j] {
                (self.lo[j], 0.0)
            } else {
                (v.hi, if fine { v.lo } else { 0.0 })
            };
        }
        let mut hit = false;
        for k in (0..self.free.len()).rev() {
            let j = self.free[k];
            let at = self.position(j);
            // (every blocking variable is on its bound now, so at least one goes when the step was cut)
            if at != Place::Inside {
                poll(cancel)?; // each removal is O(m k), and many can come at once
                if !self.kept {
                    core.keep();
                    self.kept = true;
                }
                self.place[j] = at;
                self.free.remove(k);
                core.remove(k);
                self.dropped += 1;
                hit = true;
            }
        }
        Ok(hit)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::factor::{Direct, Triangle};
    use crate::num::length;
    use crate::Matrix;
    const INF: f64 = f64::INFINITY;

    fn run<'a>(a: &'a Scaled, b: &'a [f64], lo: &'a [f64], hi: &'a [f64]) -> Run<'a> {
        let n = a.n;
        let (x, low, place) = (vec![0.0; n], vec![0.0; n], vec![Place::Inside; n]);
        Run { a, b, lo, hi, bnorm: length(b), limit: Some(9), x, low, place, free: vec![], freed: 0, dropped: 0, dual: None, kept: false }
    }

    /// A core whose steps are multiplied by a factor.
    struct Wrong<'a>(Direct<'a>, f64);
    impl Core for Wrong<'_> {
        fn clear(&mut self) {
            self.0.clear()
        }
        fn insert(&mut self, j: usize, free: &[usize]) -> Insert {
            self.0.insert(j, free)
        }
        fn remove(&mut self, pos: usize) {
            self.0.remove(pos)
        }
        fn keep(&mut self) {
            self.0.keep()
        }
        fn restore(&mut self, k: usize) -> bool {
            self.0.restore(k)
        }
        fn shift(&mut self, d: &[f64]) {
            self.0.shift(d)
        }
        fn sync(&mut self, x: &[f64]) {
            self.0.sync(x)
        }
        fn note(&mut self, w: &[f64], c: &[f64]) {
            self.0.note(w, c)
        }
        fn refine(&self, _free: &[usize], f: &[f64], t: &[f64]) -> (Vec<f64>, Vec<f64>) {
            (vec![0.0; t.len()], vec![0.0; f.len()])
        }
        fn project(&mut self) -> Option<f64> {
            self.0.project()
        }
        fn descent(&self, c: &mut Vec<f64>) {
            self.0.descent(c)
        }
        fn step(&self, free: &[usize], p: &mut Vec<f64>) {
            self.0.step(free, p);
            p.iter_mut().for_each(|v| *v *= self.1);
        }
        fn mark(&mut self) {
            self.0.mark()
        }
        fn change(&self, d: &[f64]) -> f64 {
            self.0.change(d)
        }
        fn diagonal_ratio(&self) -> f64 {
            1.0
        }
        fn margin(&self, k: usize) -> f64 {
            self.0.margin(k)
        }
        fn triangle(&self) -> &Triangle {
            self.0.triangle()
        }
    }

    #[test]
    fn a_change_must_lower_the_objective() {
        let a = Scaled::new(&Matrix::Dense { rows: 2, cols: 2, values: &[1.0, 0.0, 0.0, 1.0] }, None).unwrap();
        let b = [1.0, 1.0];
        for (k, factor) in [(0, -1.0), (1, -1.0), (0, 0.0), (1, 0.0)] {
            let mut r = run(&a, &b, &[-INF; 2], &[INF; 2]);
            let mut core = Wrong(Direct::new(&a, &b), factor);
            let end = if k == 0 { r.coarse(&mut core, None) } else { r.finish(&mut core, None) };
            assert_eq!(end, Ok(End::Finished));
            assert_eq!((r.x, r.freed, r.free.len()), (vec![0.0; 2], 0, 0));
        }
        // a step of the free variables alone, between two changes
        let mut r = run(&a, &b, &[-INF; 2], &[INF; 2]);
        let mut core = Wrong(Direct::new(&a, &b), -1.0);
        core.insert(0, &[]);
        (r.x[0], r.place[0], r.free) = (0.5, Place::Free, vec![0]);
        assert_eq!(r.finish(&mut core, None), Ok(End::Finished));
        assert_eq!((r.x, r.free), (vec![0.5, 0.0], vec![0]));
    }

    /// x_2 runs to its bound (the wrong way) and leaves: undone, and the factor is that of the first column again.
    #[test]
    fn undo_after_a_drop() {
        let a = Scaled::new(&Matrix::Dense { rows: 2, cols: 2, values: &[1.0, 0.0, 1.0, 1.0] }, None).unwrap();
        let b = [1.0, 1.0];
        for start in [Run::coarse, Run::finish] {
            let mut r = run(&a, &b, &[-INF, -0.5], &[INF; 2]);
            let mut core = Wrong(Direct::new(&a, &b), -1.0);
            assert_eq!(core.insert(0, &[]), Insert::Done);
            (r.x[0], r.place[0], r.free) = (1.0, Place::Free, vec![0]);
            assert_eq!(start(&mut r, &mut core, None), Ok(End::Finished));
            assert_eq!((r.x, r.free, r.place, r.freed, r.dropped), (vec![1.0, 0.0], vec![0], vec![Place::Free, Place::Inside], 0, 0));
            assert_eq!(core.triangle().col, vec![vec![1.0]]);
        }
    }

    /// x_1 meets its bound on the way: one call goes on to the minimiser over the other variable, from the residual at the bound.
    #[test]
    fn descends_past_a_bound() {
        let a = Scaled::new(&Matrix::Dense { rows: 3, cols: 2, values: &[1.0, 1.0, 0.0, 0.0, 1.0, 1.0] }, None).unwrap();
        let b = [4.0, 0.0, 4.0];
        let h: Vec<f64> = vec![2.0, 1.0, 1.0, 2.0];
        for fine in [false, true] {
            let mut both: [Box<dyn Core>; 2] = [Box::new(Direct::new(&a, &b)), Box::new(crate::factor::Normal::new(&a, &h, &b))];
            for core in &mut both {
                let mut r = run(&a, &b, &[-INF; 2], &[1.0, INF]);
                core.sync(&r.x);
                (r.place, r.free) = (vec![Place::Free; 2], vec![0, 1]);
                assert!(core.insert(0, &[]) == Insert::Done && core.insert(1, &[0]) == Insert::Done);
                let at = r.descend(&mut **core, &mut vec![], fine, None).unwrap();
                assert!(r.x[0] == 1.0 && (r.x[1] - 1.5).abs() < 1e-15 && r.free == [1] && at.is_some() == fine, "{:?}", r.x);
            }
        }
    }

    #[test]
    fn working_precision_leaves_a_third_of_the_changes() {
        let a = Scaled::new(&Matrix::Dense { rows: 3, cols: 3, values: &[1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0] }, None).unwrap();
        let b = [1.0, 2.0, 3.0];
        let mut r = run(&a, &b, &[-INF; 3], &[INF; 3]);
        r.limit = Some(3);
        let mut core = Direct::new(&a, &b);
        assert_eq!((r.coarse(&mut core, None), r.freed), (Ok(End::Finished), 2));
        assert_eq!((r.finish(&mut core, None), r.freed), (Ok(End::Finished), 3));
        assert_eq!(r.x, b);
    }

    #[test]
    fn inner_loops_ask_for_cancel() {
        let a = Scaled::new(&Matrix::Dense { rows: 2, cols: 2, values: &[1.0, 0.0, 0.0, 1.0] }, None).unwrap();
        let b = [1.0, 1.0];
        let mut core = Direct::new(&a, &b);
        let stop = || true;
        let mut r = run(&a, &b, &[-INF; 2], &[INF; 2]);
        core.sync(&r.x);
        core.insert(0, &[]);
        r.free = vec![0];
        assert_eq!(r.descend(&mut core, &mut vec![], false, Some(&stop)).err(), Some(Error::Cancelled));
        assert_eq!(r.x, [0.0; 2]);
        // both variables meet their bounds in one step: asked before each removal
        core.insert(1, &[0]);
        r.free = vec![0, 1];
        r.lo = &[-1.0; 2];
        let count = std::cell::Cell::new(0);
        let ask = || {
            count.set(count.get() + 1);
            false
        };
        assert_eq!(r.advance(&mut core, &[-9.0, -9.0], true, Some(&ask)), Ok(true));
        assert_eq!((count.get(), r.dropped, r.free.len(), r.x.as_slice()), (2, 2, 0, &[-1.0; 2][..]));
        r.free = vec![0];
        assert_eq!(r.rebuild(&mut core, Some(&stop)), Err(Error::Cancelled));
    }
}
