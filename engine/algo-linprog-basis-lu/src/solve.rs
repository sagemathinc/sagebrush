//! Triangular solves for dense and sparse right-hand sides, and the residual test that every solution passes.

use crate::lines::Lines;
use crate::{BasisLu, Error, Quality, Solution, SparseSolution, Ticker, NONE};

/// Accept when max |r_i| is at most this multiple of the scale; SPEC.md proves the factor 1e-9 from it.
const ACCEPT: f64 = 0.7e-9;
/// Refine when some row has a larger |r_i| / t_i.
const REFINE: f64 = 1e-11;
/// A residual up to this part of the common scale is rounding, whatever its size: it never speaks against the refined solution.
const ROUNDING: f64 = 1e-14;
/// Steps of refinement at most.
const STEPS: usize = 2;
/// The smallest scale for which underflow is harmless in the test without scaling.
const TINY: f64 = 1e-290;

/// A vector of length m: zero outside `pat` if there is a pattern.
#[derive(Debug, Clone)]
pub(crate) struct Vecx {
    pub val: Vec<f64>,
    pub pat: Option<Vec<u32>>,
}

/// Work arrays, kept between calls. All vectors in `pool` are zero and of length m.
#[derive(Debug, Clone, Default)]
pub(crate) struct Work {
    pool: Vec<Vec<f64>>,
    mark: Vec<u32>,
    epoch: u32,
    stack: Vec<(u32, u32)>,
    topo: Vec<u32>,
}

impl Work {
    pub fn take(&mut self, m: usize) -> Vec<f64> {
        let v = self.pool.pop().unwrap_or_else(|| vec![0.0; m]);
        debug_assert!(v.iter().all(|&x| x == 0.0), "a work array came back dirty");
        v
    }
    pub fn give(&mut self, mut v: Vecx) {
        match &v.pat {
            Some(p) => p.iter().for_each(|&i| v.val[i as usize] = 0.0),
            None => v.val.fill(0.0),
        }
        self.pool.push(v.val);
    }
    /// A fresh mark value: no position has it.
    fn fresh(&mut self, m: usize) -> u32 {
        if self.mark.len() != m || self.epoch == u32::MAX {
            self.mark = vec![0; m];
            self.epoch = 0;
        }
        self.epoch += 1;
        self.epoch
    }

    /// Depth-first search from `pat`; leaves the positions reached in `topo`, each after all those it leads to.
    /// False if more than `budget` positions and entries were visited.
    fn reach(&mut self, g: &Lines, pat: &[u32], budget: usize, m: usize) -> bool {
        let e = self.fresh(m);
        self.topo.clear();
        self.stack.clear();
        let mut visited = 0usize;
        for &s in pat {
            if self.mark[s as usize] == e {
                continue;
            }
            self.mark[s as usize] = e;
            visited += 1 + g.len(s as usize);
            if visited > budget {
                return false;
            }
            self.stack.push((s, 0));
            while let Some(top) = self.stack.last_mut() {
                let (node, at) = (top.0, top.1 as usize);
                let edges = g.idx(node as usize);
                match edges[at..].iter().position(|&x| self.mark[x as usize] != e) {
                    Some(q) => {
                        let x = edges[at + q];
                        top.1 = (at + q + 1) as u32;
                        self.mark[x as usize] = e;
                        visited += 1 + g.len(x as usize);
                        if visited > budget {
                            return false;
                        }
                        self.stack.push((x, 0));
                    }
                    None => {
                        self.topo.push(node);
                        self.stack.pop();
                    }
                }
            }
        }
        true
    }
}

/// The order in which a dense solve runs over the positions.
pub(crate) enum Seq<'a> {
    Forward(&'a [u32]),
    Backward(&'a [u32]),
}

/// Solves with the triangle whose column k is `g` line k plus `diag[k]` (1 without `diag`): each position, once final,
/// is subtracted from those it leads to. `mag` collects the largest magnitude met at each position.
pub(crate) fn push_solve(
    g: &Lines,
    diag: Option<&[f64]>,
    seq: Seq,
    v: &mut Vecx,
    mut mag: Option<&mut [f64]>,
    w: &mut Work,
    t: &mut Ticker,
) -> Result<(), Error> {
    let m = v.val.len();
    let budget = (m + g.live()) / 8 + 32;
    let sparse = match &v.pat {
        Some(p) => w.reach(g, p, budget, m),
        None => false,
    };
    let x = &mut v.val;
    let mut step = |k: u32| -> Result<(), Error> {
        let k = k as usize;
        if x[k] == 0.0 {
            return Ok(());
        }
        if let Some(d) = diag {
            x[k] /= d[k];
        }
        let xk = x[k];
        match &mut mag {
            None => g.iter(k).for_each(|(i, a)| x[i as usize] -= a * xk),
            Some(mag) => g.iter(k).for_each(|(i, a)| {
                let s = a * xk;
                x[i as usize] -= s;
                mag[i as usize] = mag[i as usize].max(s.abs());
            }),
        }
        t.tick(g.len(k) + 1)
    };
    if sparse {
        w.topo.iter().rev().try_for_each(|&k| step(k))?;
        v.pat = Some(w.topo.clone());
    } else {
        match seq {
            Seq::Forward(s) => s.iter().filter(|&&k| k != NONE).try_for_each(|&k| step(k))?,
            Seq::Backward(s) => s.iter().rev().filter(|&&k| k != NONE).try_for_each(|&k| step(k))?,
        }
        v.pat = None;
    }
    Ok(())
}

/// The computed residual r = a - Bx and what the test says of it.
struct Tested {
    r: Vecx,
    /// t_i = |a_i| + sum |b_ij x_j|, with the pattern of `r`.
    abs: Vecx,
    /// max |r_i| and T = max t_i.
    top: f64,
    scale: f64,
    relative: f64,
    rowwise: f64,
    ok: bool,
}

impl Tested {
    /// Whether the refined solution, which this belongs to, is kept in place of the one before. The residuals themselves are compared, as both
    /// solve the same system: a wrong and huge x has a huge T, so its `relative` and `ok` can look good. `rowwise` has no say: in a
    /// row whose true terms are all 0 it is about 1 for any noise, however small, and hides what the refinement did.
    fn replaces(&self, first: &Tested) -> bool {
        self.top <= first.top.max(ROUNDING * self.scale.min(first.scale))
    }
}

/// x 2^e, for any e.
fn scale2(mut x: f64, mut e: i32) -> f64 {
    let two = |e: i32| f64::from_bits(((e + 1023) as u64) << 52);
    while e > 1000 {
        x *= two(1000);
        e -= 1000;
    }
    while e < -1000 {
        x *= two(-1000);
        e += 1000;
    }
    x * two(e)
}

/// e with 2^e <= x < 2^(e + 1), for finite x > 0.
fn exponent(x: f64) -> i32 {
    let e = |x: f64| (x.to_bits() >> 52) as i32 - 1023;
    if x < f64::MIN_POSITIVE {
        e(scale2(x, 100)) - 100
    } else {
        e(x)
    }
}

fn largest(v: &Vecx) -> f64 {
    let f = |a: f64, x: f64| if x.is_nan() { f64::INFINITY } else { a.max(x.abs()) };
    match &v.pat {
        Some(p) => p.iter().fold(0.0, |a, &i| f(a, v.val[i as usize])),
        None => v.val.iter().fold(0.0, |a, &x| f(a, x)),
    }
}

/// Calls `f` for each position that may be nonzero.
fn each(pat: &Option<Vec<u32>>, m: usize, mut f: impl FnMut(usize) -> Result<(), Error>) -> Result<(), Error> {
    match pat {
        Some(p) => p.iter().try_for_each(|&i| f(i as usize)),
        None => (0..m).try_for_each(f),
    }
}

/// The first test of SPEC.md for M x = a, M given by columns.
fn test(cols: &Lines, x: &Vecx, a: &Vecx, w: &mut Work, t: &mut Ticker) -> Result<Tested, Error> {
    let m = a.val.len();
    let mut r = w.take(m);
    let mut abs = w.take(m);
    // the rows touched, if both vectors have a pattern
    let mut pat = match (&x.pat, &a.pat) {
        (Some(_), Some(p)) => Some(p.clone()),
        _ => None,
    };
    let e = w.fresh(m);
    each(&a.pat, m, |i| {
        r[i] = a.val[i];
        abs[i] = a.val[i].abs();
        w.mark[i] = e;
        Ok(())
    })?;
    each(&x.pat, m, |j| {
        let xj = x.val[j];
        if xj != 0.0 {
            for (i, b) in cols.iter(j) {
                let i = i as usize;
                let s = b * xj;
                r[i] -= s;
                abs[i] += s.abs();
                if let Some(p) = &mut pat {
                    if w.mark[i] != e {
                        w.mark[i] = e;
                        p.push(i as u32);
                    }
                }
            }
            t.tick(cols.len(j))?;
        }
        t.tick(1)
    })?;
    let (r, abs) = (Vecx { val: r, pat: pat.clone() }, Vecx { val: abs, pat });
    let (top, scale) = (largest(&r), largest(&abs));
    let mut rowwise = 0.0f64;
    each(&r.pat, m, |i| {
        if r.val[i] != 0.0 {
            let q = r.val[i].abs() / abs.val[i];
            rowwise = rowwise.max(if q.is_nan() { f64::INFINITY } else { q });
        }
        Ok(())
    })?;
    let ok = scale.is_finite() && scale >= TINY && top <= ACCEPT * scale;
    Ok(Tested { r, abs, top, scale, relative: if top == 0.0 { 0.0 } else { top / scale }, rowwise, ok })
}

/// The second test of SPEC.md: against norm(M) norm(x) + norm(a), scaled. Returns the relative residual if it passes.
fn full_test(cols: &Lines, rows: &Lines, x: &Vecx, a: &Vecx, w: &mut Work, t: &mut Ticker) -> Result<Option<f64>, Error> {
    let m = a.val.len();
    let mut mb = 0.0f64;
    for i in 0..m {
        mb = rows.iter(i).fold(mb, |a, e| a.max(e.1.abs()));
        t.tick(rows.len(i) + 1)?;
    }
    let mx = largest(x);
    if !(mb > 0.0 && mx > 0.0 && mx.is_finite()) {
        return Ok(None);
    }
    let (eb, ex) = (exponent(mb), exponent(mx));
    let mut norm = 0.0f64;
    for i in 0..m {
        norm = norm.max(rows.iter(i).map(|e| scale2(e.1, -eb).abs()).sum());
        t.tick(rows.len(i) + 1)?;
    }
    let mut r = Vecx { val: w.take(m), pat: None };
    for (ri, &ai) in r.val.iter_mut().zip(&a.val) {
        *ri = scale2(ai, -eb - ex);
    }
    let scale = norm * scale2(mx, -ex) + largest(&r);
    each(&x.pat, m, |j| {
        let xj = scale2(x.val[j], -ex);
        cols.iter(j).for_each(|(i, b)| r.val[i as usize] -= scale2(b, -eb) * xj);
        t.tick(cols.len(j) + 1)
    })?;
    let top = largest(&r);
    w.give(r);
    Ok((scale.is_finite() && top <= ACCEPT * scale).then(|| top / scale))
}

/// The union of two patterns.
fn union(a: &Option<Vec<u32>>, b: &Option<Vec<u32>>, m: usize, w: &mut Work) -> Option<Vec<u32>> {
    let (Some(a), Some(b)) = (a, b) else { return None };
    let e = w.fresh(m);
    let mut out = a.clone();
    a.iter().for_each(|&i| w.mark[i as usize] = e);
    out.extend(b.iter().copied().filter(|&i| w.mark[i as usize] != e));
    Some(out)
}

impl BasisLu {
    /// One copy of `v`, from the pool.
    fn copy(&mut self, v: &Vecx) -> Vecx {
        let mut val = self.work.take(self.m);
        match &v.pat {
            Some(p) => p.iter().for_each(|&i| val[i as usize] = v.val[i as usize]),
            None => val.copy_from_slice(&v.val),
        }
        Vecx { val, pat: v.pat.clone() }
    }

    /// `v` with position i moved to `to[i]`.
    fn rename(&mut self, mut v: Vecx, to_slot: bool) -> Vecx {
        let to = if to_slot { &self.slot_of } else { &self.row_of };
        let mut val = self.work.take(self.m);
        let pat = match &mut v.pat {
            Some(p) => {
                for i in p.iter_mut() {
                    let k = *i as usize;
                    *i = to[k];
                    val[*i as usize] = std::mem::take(&mut v.val[k]);
                }
                v.pat.take()
            }
            None => {
                v.val.iter_mut().zip(to).for_each(|(x, &k)| val[k as usize] = std::mem::take(x));
                None
            }
        };
        self.work.pool.push(v.val);
        Vecx { val, pat }
    }

    /// v <- R_k^-1 ... R_1^-1 L^-1 v, by rows.
    pub(crate) fn lower(&mut self, v: &mut Vecx, mut mag: Option<&mut [f64]>, t: &mut Ticker) -> Result<(), Error> {
        push_solve(&self.lcol, None, Seq::Forward(&self.lcol_seq), v, mag.as_deref_mut(), &mut self.work, t)?;
        // membership in the pattern, for the rows that the etas fill
        let e = self.work.fresh(self.m);
        if let Some(p) = &v.pat {
            p.iter().for_each(|&i| self.work.mark[i as usize] = e);
        }
        for (k, &r) in self.eta_row.iter().enumerate() {
            let r = r as usize;
            let mut top = 0.0f64;
            let mut sum = 0.0;
            for (i, q) in self.etas.iter(k) {
                let s = q * v.val[i as usize];
                sum += s;
                top = top.max(s.abs());
            }
            if let Some(mag) = &mut mag {
                mag[r] = mag[r].max(top);
            }
            // also when the terms cancel exactly: then mag[r] is set, and the row must be in the pattern to be cleared
            if sum != 0.0 || top > 0.0 {
                v.val[r] -= sum;
                if let Some(p) = &mut v.pat {
                    if self.work.mark[r] != e {
                        self.work.mark[r] = e;
                        p.push(r as u32);
                    }
                }
            }
            t.tick(self.etas.len(k) + 1)?;
        }
        Ok(())
    }

    /// v <- U^-1 v and rows to slots.
    pub(crate) fn upper(&mut self, mut v: Vecx, t: &mut Ticker) -> Result<Vecx, Error> {
        push_solve(&self.ucol, Some(&self.diag), Seq::Backward(&self.order), &mut v, None, &mut self.work, t)?;
        Ok(self.rename(v, true))
    }

    /// B^-1 v, or B'^-1 v if `trans`, without any test.
    fn raw(&mut self, mut v: Vecx, trans: bool, t: &mut Ticker) -> Result<Vecx, Error> {
        if !trans {
            self.lower(&mut v, None, t)?;
            return self.upper(v, t);
        }
        let mut v = self.rename(v, false);
        push_solve(&self.urow, Some(&self.diag), Seq::Forward(&self.order), &mut v, None, &mut self.work, t)?;
        self.lower_transposed(&mut v, t)?;
        Ok(v)
    }

    /// v <- L'^-1 R_1'^-1 ... R_k'^-1 v, by rows.
    pub(crate) fn lower_transposed(&mut self, v: &mut Vecx, t: &mut Ticker) -> Result<(), Error> {
        let e = self.work.fresh(self.m);
        if let Some(p) = &v.pat {
            p.iter().for_each(|&i| self.work.mark[i as usize] = e);
        }
        for (k, &r) in self.eta_row.iter().enumerate().rev() {
            let z = v.val[r as usize];
            if z == 0.0 {
                continue;
            }
            for (i, q) in self.etas.iter(k) {
                v.val[i as usize] -= q * z;
                if let Some(p) = &mut v.pat {
                    if self.work.mark[i as usize] != e {
                        self.work.mark[i as usize] = e;
                        p.push(i);
                    }
                }
            }
            t.tick(self.etas.len(k) + 1)?;
        }
        push_solve(&self.lrow, None, Seq::Backward(&self.lrow_seq), v, None, &mut self.work, t)
    }

    fn test(&mut self, x: &Vecx, a: &Vecx, trans: bool, t: &mut Ticker) -> Result<Tested, Error> {
        test(if trans { &self.brow } else { &self.bcol }, x, a, &mut self.work, t)
    }

    /// The solution of B x = a (B'x = a), tested, given a first `x`. `doubt` receives |r_i| + 2^-52 t_i for the rows
    /// with t_i > 0: how far the residual of the solution may be from zero there.
    pub(crate) fn finish(
        &mut self,
        x: Vecx,
        a: Vecx,
        trans: bool,
        doubt: Option<&mut Vec<(u32, f64)>>,
        t: &mut Ticker,
    ) -> Result<(Vecx, Quality), Error> {
        if largest(&a) == 0.0 {
            self.work.give(x);
            return Ok((a, Quality { relative: 0.0, rowwise: 0.0, refined: false }));
        }
        let mut x = x;
        let mut got = self.test(&x, &a, trans, t)?;
        let mut refined = false;
        for _ in 0..STEPS {
            if got.ok && got.rowwise <= REFINE || !got.top.is_finite() {
                break;
            }
            let r = self.copy(&got.r);
            let d = self.raw(r, trans, t)?;
            let mut y = self.copy(&x);
            y.pat = union(&x.pat, &d.pat, self.m, &mut self.work);
            each(&d.pat, self.m, |i| {
                y.val[i] += d.val[i];
                Ok(())
            })?;
            self.work.give(d);
            let new = self.test(&y, &a, trans, t)?;
            if new.replaces(&got) {
                self.work.give(std::mem::replace(&mut x, y));
                let old = std::mem::replace(&mut got, new);
                self.work.give(old.r);
                self.work.give(old.abs);
                refined = true;
            } else {
                self.work.give(y);
                self.work.give(new.r);
                self.work.give(new.abs);
                break;
            }
        }
        let Tested { r, abs, mut relative, rowwise, ok, .. } = got;
        if let Some(doubt) = doubt {
            each(&abs.pat, self.m, |i| {
                if abs.val[i] > 0.0 {
                    doubt.push((i as u32, r.val[i].abs() + f64::EPSILON * abs.val[i]));
                }
                Ok(())
            })?;
        }
        self.work.give(r);
        self.work.give(abs);
        if !largest(&x).is_finite() {
            return Err(Error::Overflow);
        }
        if !ok {
            let (cols, rows) = if trans { (&self.brow, &self.bcol) } else { (&self.bcol, &self.brow) };
            match full_test(cols, rows, &x, &a, &mut self.work, t)? {
                Some(q) => relative = q,
                None => return Err(Error::Residual { relative }),
            }
        }
        self.work.give(a);
        Ok((x, Quality { relative, rowwise, refined }))
    }

    fn solve(&mut self, a: Vecx, trans: bool, t: &mut Ticker) -> Result<(Vecx, Quality), Error> {
        let c = self.copy(&a);
        let x = self.raw(c, trans, t)?;
        self.finish(x, a, trans, None, t)
    }

    pub(crate) fn nonsingular(&self) -> Result<(), Error> {
        if self.rank < self.m {
            return Err(Error::Singular { rank: self.rank });
        }
        Ok(())
    }

    /// Checks a sparse vector and loads it.
    pub(crate) fn load(&mut self, idx: &[u32], val: &[f64]) -> Result<Vecx, Error> {
        if idx.len() != val.len() {
            return Err(Error::Shape("as many indices as values are needed"));
        }
        if let Some(&i) = idx.iter().find(|&&i| i as usize >= self.m) {
            return Err(Error::IndexOutOfRange { index: i as usize, limit: self.m });
        }
        if val.iter().any(|v| !v.is_finite()) {
            return Err(Error::NonFinite);
        }
        let e = self.work.fresh(self.m);
        for &i in idx {
            if self.work.mark[i as usize] == e {
                return Err(Error::RepeatedIndex { index: i as usize });
            }
            self.work.mark[i as usize] = e;
        }
        let mut v = Vecx { val: self.work.take(self.m), pat: Some(Vec::with_capacity(idx.len())) };
        for (&i, &a) in idx.iter().zip(val) {
            if a != 0.0 {
                v.val[i as usize] = a;
                if let Some(p) = &mut v.pat {
                    p.push(i);
                }
            }
        }
        Ok(v)
    }

    pub(crate) fn unload(&mut self, v: Vecx, quality: Quality) -> SparseSolution {
        let mut idx: Vec<u32> = match &v.pat {
            Some(p) => p.clone(),
            None => (0..self.m as u32).collect(),
        };
        idx.retain(|&i| v.val[i as usize] != 0.0);
        let val = idx.iter().map(|&i| v.val[i as usize]).collect();
        self.work.give(v);
        SparseSolution { idx, val, quality }
    }

    fn dense(&mut self, rhs: &[f64], trans: bool, cancel: &dyn Fn() -> bool) -> Result<Solution, Error> {
        let mut t = Ticker::new(cancel)?;
        if rhs.len() != self.m {
            return Err(Error::Shape("the right-hand side must have length m"));
        }
        if rhs.iter().any(|v| !v.is_finite()) {
            return Err(Error::NonFinite);
        }
        self.nonsingular()?;
        let mut val = self.work.take(self.m);
        val.copy_from_slice(rhs);
        let (v, quality) = self.solve(Vecx { val, pat: None }, trans, &mut t)?;
        Ok(Solution { x: v.val, quality })
    }

    fn sparse(&mut self, idx: &[u32], val: &[f64], trans: bool, cancel: &dyn Fn() -> bool) -> Result<SparseSolution, Error> {
        let mut t = Ticker::new(cancel)?;
        let v = self.load(idx, val)?;
        self.nonsingular()?;
        let (v, quality) = self.solve(v, trans, &mut t)?;
        Ok(self.unload(v, quality))
    }

    /// Solves B x = a. `a` is indexed by rows, the solution by slots.
    pub fn ftran(&mut self, a: &[f64], cancel: &dyn Fn() -> bool) -> Result<Solution, Error> {
        self.dense(a, false, cancel)
    }
    /// Solves B'y = c. `c` is indexed by slots, the solution by rows.
    pub fn btran(&mut self, c: &[f64], cancel: &dyn Fn() -> bool) -> Result<Solution, Error> {
        self.dense(c, true, cancel)
    }
    /// As `ftran`, for a right-hand side given by its entries; the time follows the operations needed.
    pub fn ftran_sparse(&mut self, idx: &[u32], val: &[f64], cancel: &dyn Fn() -> bool) -> Result<SparseSolution, Error> {
        self.sparse(idx, val, false, cancel)
    }
    /// As `btran`, for a right-hand side given by its entries.
    pub fn btran_sparse(&mut self, idx: &[u32], val: &[f64], cancel: &dyn Fn() -> bool) -> Result<SparseSolution, Error> {
        self.sparse(idx, val, true, cancel)
    }

    /// The larger relative residual, without refinement, of B x = B v and B'y = B'v for a fixed vector v of signs. The scale is that of the
    /// exact solution v if it is smaller than that of x: a wrong and huge x must not look good beside its own terms.
    pub(crate) fn probe(&mut self, t: &mut Ticker) -> Result<f64, Error> {
        let mut state = 0x9e37_79b9_7f4a_7c15u64;
        let v: Vec<f64> = (0..self.m)
            .map(|_| {
                state ^= state << 13;
                state ^= state >> 7;
                state ^= state << 17;
                if state >> 63 == 0 { 1.0 } else { -1.0 }
            })
            .collect();
        let mut worst = 0.0f64;
        for trans in [false, true] {
            let mut a = Vecx { val: self.work.take(self.m), pat: None };
            // row i of B v is the i-th line of the other direction
            let lines = if trans { &self.bcol } else { &self.brow };
            let mut size = 0.0f64;
            for (i, x) in a.val.iter_mut().enumerate() {
                *x = lines.iter(i).map(|(j, b)| b * v[j as usize]).sum();
                size = size.max(x.abs() + lines.iter(i).map(|e| e.1.abs()).sum::<f64>());
                t.tick(lines.len(i) + 1)?;
            }
            if !largest(&a).is_finite() {
                self.work.give(a);
                return Ok(f64::INFINITY);
            }
            let c = self.copy(&a);
            let x = self.raw(c, trans, t)?;
            let got = self.test(&x, &a, trans, t)?;
            let bad = if got.top == 0.0 { 0.0 } else { got.top / got.scale.min(size) };
            worst = worst.max(if bad.is_nan() { f64::INFINITY } else { bad });
            [x, a, got.r, got.abs].into_iter().for_each(|v| self.work.give(v));
        }
        Ok(worst)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{ColMatrix, Options};

    const NEVER: &dyn Fn() -> bool = &|| false;

    /// The rows are (b, 0), (0, 1), (1, 1).
    fn three(b: f64) -> BasisLu {
        let a = ColMatrix::new(3, 2, &[0, 2, 4], &[0, 2, 1, 2], &[b, 1.0, 1.0, 1.0]).unwrap();
        BasisLu::factor(&a, &[0, 1, 4], Options::default(), NEVER).unwrap()
    }

    fn vector(v: &[f64]) -> Vecx {
        Vecx { val: v.to_vec(), pat: None }
    }

    /// x = (1 + d, 0, -1 - d) for a = (1, 0, 0) and b = 1: r = (-d, 0, 0), t = (2 + d, 0, 2 + 2d). So `relative` is
    /// d / (2 + 2d) and `rowwise` d / (2 + d). It is accepted up to 0.7e-9 and left alone up to 1e-11.
    #[test]
    fn the_first_test() {
        for (d, ok) in [(1.39e-9, true), (1.41e-9, false)] {
            let mut lu = three(1.0);
            let (x, a, mut t) = (vector(&[1.0 + d, 0.0, -1.0 - d]), vector(&[1.0, 0.0, 0.0]), Ticker::new(NEVER).unwrap());
            let got = lu.test(&x, &a, false, &mut t).unwrap();
            assert_eq!(got.ok, ok);
            assert!((got.relative / (d / (2.0 + 2.0 * d)) - 1.0).abs() < 1e-6 && (got.rowwise / (d / (2.0 + d)) - 1.0).abs() < 1e-6);
            assert!((got.abs.val[0] - 2.0 - d).abs() < 1e-15 && (got.abs.val[2] - 2.0 - 2.0 * d).abs() < 1e-15);
        }
        for (d, refined) in [(1.99e-11, false), (2.01e-11, true)] {
            let mut lu = three(1.0);
            let (x, a, mut t) = (vector(&[1.0 + d, 0.0, -1.0 - d]), vector(&[1.0, 0.0, 0.0]), Ticker::new(NEVER).unwrap());
            let mut doubt = vec![];
            let (x, q) = lu.finish(x, a, false, Some(&mut doubt), &mut t).unwrap();
            assert_eq!((q.refined, x.val[0] == 1.0, q.rowwise == 0.0), (refined, refined, refined));
            // |r_i| + 2^-52 t_i for the rows with t_i > 0
            let w = if refined { 0.0 } else { 1.0 + d - 1.0 } + 2.0 * f64::EPSILON;
            assert!(doubt.len() == 2 && doubt[0].0 == 0 && doubt[1].0 == 2 && (doubt[0].1 - w).abs() < 1e-17);
        }
    }

    /// The solution before stays if the refined one has the larger residual, and one above 1e-14 of the smaller of the two scales. `ok` and `rowwise` have no say.
    #[test]
    fn the_better_solution() {
        let t = |top, scale, ok| Tested { r: vector(&[]), abs: vector(&[]), top, scale, relative: top / scale, rowwise: if ok { 0.5 } else { 1.0 }, ok };
        for (new, first, kept) in [
            (t(2.0e-11, 1.0, true), t(2.1e-11, 1.0, true), true),
            (t(2.1e-11, 1.0, true), t(2.0e-11, 1.0, true), false),
            // rounding, beside either scale if it is the smaller one
            (t(0.99e-14, 1.0, true), t(1e-17, 1e3, true), true),
            (t(1.01e-14, 1.0, true), t(1e-17, 1e3, true), false),
            (t(0.99e-14, 1e3, true), t(1e-17, 1.0, true), true),
            (t(1.01e-14, 1e3, true), t(1e-17, 1.0, true), false),
            // the numbers of a review for F1: the first solution is wrong and has a huge scale; and the other way round
            (t(1.4e-8, 2.0, false), t(4.8e-5, 2.9e8, true), true),
            (t(4.8e-5, 2.9e8, true), t(1.4e-8, 2.0, false), false),
            (t(1.0, 1e10, true), t(f64::INFINITY, f64::INFINITY, false), true),
            (t(f64::INFINITY, f64::INFINITY, false), t(1.0, 1e10, true), false),
        ] {
            assert_eq!(new.replaces(&first), kept, "{} {} after {} {}", new.top, new.scale, first.top, first.scale);
        }
    }

    /// The first solution is (1 + d, 0, -1 - d) as in `the_first_test`, and the diagonal of U is divided by z. The correction for a residual (p, 0, q) is
    /// (z p, 0, z (q - z p)), which leaves ((1 - z) p, 0, (1 - z) (q - z p)). It begins with (-d, 0, 0). With z = 3 the largest entry goes from d to 6 d, and the refined
    /// solution is dropped. With z = 1.25 it goes to 0.3125 d and in the second step to 0.15625 d. A third one would be possible, but there is none. T is 2.
    #[test]
    fn two_steps_while_they_help() {
        for (z, refined, left) in [(3.0, false, 1.0), (1.25, true, 0.15625)] {
            let d = 1e-9;
            let mut lu = three(1.0);
            lu.diag.iter_mut().for_each(|p| *p /= z);
            let (x, a, mut t) = (vector(&[1.0 + d, 0.0, -1.0 - d]), vector(&[1.0, 0.0, 0.0]), Ticker::new(NEVER).unwrap());
            let (_, q) = lu.finish(x, a, false, None, &mut t).unwrap();
            assert_eq!(q.refined, refined);
            assert!((q.relative / (left * d / 2.0) - 1.0).abs() < 1e-5, "{}", q.relative);
        }
    }

    /// The scale of the first test must be at least 1e-290; here it is 2a.
    #[test]
    fn small_scales() {
        for (a, ok) in [(0.51e-290, true), (0.49e-290, false)] {
            let mut t = Ticker::new(NEVER).unwrap();
            assert_eq!(three(1.0).test(&vector(&[a, 0.0, -a]), &vector(&[a, 0.0, 0.0]), false, &mut t).unwrap().ok, ok);
        }
    }

    /// With x = (0, 1.5, 0), a = (e, 1.5, 1.5): r = (e, 0, 0), and norm(B) norm(x) + norm(a) = 9 + 1.5 = 10.5 for b = 6. For b = 1 row 2, which is
    /// (1, 1, 1) with the slack, has the largest sum, and it is 4.5 + 1.5 = 6. All is scaled by 2^-500.
    #[test]
    fn the_second_test() {
        let s = 2f64.powi(-500);
        for (b, scale, e, ok) in [(6.0, 10.5, 7.34e-9, true), (6.0, 10.5, 7.36e-9, false), (1.0, 6.0, 4.19e-9, true), (1.0, 6.0, 4.21e-9, false)] {
            let lu = three(b);
            let (x, a) = (vector(&[0.0, 1.5 * s, 0.0]), vector(&[e * s, 1.5 * s, 1.5 * s]));
            let mut t = Ticker::new(NEVER).unwrap();
            let q = full_test(&lu.bcol, &lu.brow, &x, &a, &mut Work::default(), &mut t).unwrap();
            assert_eq!(q.is_some(), ok);
            assert!(q.is_none_or(|q| (q / (e / scale) - 1.0).abs() < 1e-9), "{q:?}");
        }
    }

    #[test]
    fn powers_of_two() {
        assert_eq!((exponent(1.0), exponent(0.75), exponent(5e-324), exponent(f64::MAX)), (0, -1, -1074, 1023));
        assert_eq!((scale2(3.0, 4), scale2(1.0, -1074), scale2(5e-324, 2097)), (48.0, 5e-324, 2f64.powi(1023)));
    }
}
