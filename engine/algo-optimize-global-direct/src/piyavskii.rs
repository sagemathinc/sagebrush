//! The method of Piyavskii and Shubert for one variable and a known
//! Lipschitz constant, with directed rounding.

use crate::iv::Iv;
use crate::{Claim, Error};
use std::cmp::Ordering;
use std::collections::BinaryHeap;

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct PiyavskiiOptions {
    /// Stop when upper - lower <= tol (>= 0).
    pub tol: f64,
    /// A bound on the error of every value f returns (>= 0), its own rounding included:
    /// with 0 a correct but tight constant can be refused.
    pub f_err: f64,
    /// At most this many evaluations (at least 2).
    pub max_evals: usize,
}
impl Default for PiyavskiiOptions {
    fn default() -> Self {
        PiyavskiiOptions { tol: 1e-6, f_err: 0.0, max_evals: 100_000 }
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct PiyavskiiResult {
    /// The best sampled point and the value returned there.
    pub x: f64,
    pub f: f64,
    /// lower <= min f <= upper.
    pub lower: f64,
    pub upper: f64,
    pub evals: usize,
    /// upper - lower <= tol.
    pub converged: bool,
    /// Disjoint intervals, in order, that contain every global minimiser.
    pub candidates: Vec<(f64, f64)>,
    /// [`Claim::Enclosure`], given that the constant and f_err are right.
    pub claim: Claim,
}

#[derive(Clone, Copy)]
struct Piece {
    bound: f64,
    a: f64,
    b: f64,
    fa: f64,
    fb: f64,
}
impl Ord for Piece {
    fn cmp(&self, o: &Self) -> Ordering {
        o.bound.total_cmp(&self.bound).then(o.a.total_cmp(&self.a))
    }
}
impl PartialOrd for Piece {
    fn partial_cmp(&self, o: &Self) -> Option<Ordering> {
        Some(self.cmp(o))
    }
}
impl PartialEq for Piece {
    fn eq(&self, o: &Self) -> bool {
        self.cmp(o) == Ordering::Equal
    }
}
impl Eq for Piece {}

/// Minimises f on [a, b], given |f(x) - f(y)| <= l |x - y| there.
pub fn piyavskii(
    f: &mut dyn FnMut(f64) -> f64,
    a: f64,
    b: f64,
    l: f64,
    opts: &PiyavskiiOptions,
    cancel: &mut dyn FnMut() -> bool,
) -> Result<PiyavskiiResult, Error> {
    if !a.is_finite() || !b.is_finite() {
        return Err(Error::NonFiniteBound(0));
    }
    if a > b {
        return Err(Error::CrossedBounds(0));
    }
    if !(l >= 0.0 && l.is_finite()) {
        return Err(Error::BadOption("Lipschitz constant"));
    }
    if !(opts.tol >= 0.0 && opts.tol.is_finite()) {
        return Err(Error::BadOption("tol"));
    }
    if !(opts.f_err >= 0.0 && opts.f_err.is_finite()) {
        return Err(Error::BadOption("f_err"));
    }
    if opts.max_evals < 2 {
        return Err(Error::BadOption("max_evals"));
    }
    let mut evals = 0;
    let mut best = (f64::NAN, f64::INFINITY);
    let mut at = |x: f64, evals: &mut usize, best: &mut (f64, f64)| -> Result<f64, Error> {
        if cancel() {
            return Err(Error::Cancelled);
        }
        *evals += 1;
        let v = f(x);
        if !v.is_finite() {
            return Err(Error::NonFiniteValue(x));
        }
        if v < best.1 {
            *best = (x, v);
        }
        Ok(v)
    };
    let (li, err) = (Iv::point(l), Iv::point(opts.f_err));
    let p = |x: f64| Iv::point(x);
    let fa = at(a, &mut evals, &mut best)?;
    if a == b {
        let r = p(fa);
        return Ok(PiyavskiiResult {
            x: a,
            f: fa,
            lower: r.sub(err).lo,
            upper: r.add(err).hi,
            evals,
            converged: r.add(err).hi - r.sub(err).lo <= opts.tol,
            candidates: vec![(a, a)],
            claim: Claim::Enclosure,
        });
    }
    // the least value the two cones allow on [a, b]
    let piece = |a: f64, b: f64, fa: f64, fb: f64| -> Result<Piece, Error> {
        let rise = li.mul(p(b).sub(p(a)));
        let gap = p(fa).sub(p(fb)).abs().sub(p(2.0).mul(err));
        if gap.lo > rise.hi {
            return Err(Error::LipschitzViolated { x1: a, x2: b });
        }
        let half = p(0.5);
        let bound = half.mul(p(fa)).add(half.mul(p(fb))).sub(half.mul(rise)).sub(err).lo;
        Ok(Piece { bound: bound.min(p(fa).sub(err).lo).min(p(fb).sub(err).lo), a, b, fa, fb })
    };
    let fb = at(b, &mut evals, &mut best)?;
    let mut heap = BinaryHeap::from([piece(a, b, fa, fb)?]);
    let mut done: Vec<Piece> = Vec::new(); // no double strictly inside
    let mut floor = f64::INFINITY; // the least bound among them
    loop {
        let upper = p(best.1).add(err).hi;
        let Some(top) = heap.peek().copied() else { break };
        let lower = top.bound.min(floor);
        // when a finished piece holds the least bound, nothing more can be gained
        if p(upper).sub(p(lower)).hi <= opts.tol || floor <= top.bound || evals >= opts.max_evals {
            break;
        }
        heap.pop();
        let mid = 0.5 * top.a + 0.5 * top.b;
        let mut x = if l > 0.0 { mid + (0.5 * top.fa - 0.5 * top.fb) / l } else { mid };
        if !(x > top.a && x < top.b) {
            x = mid;
        }
        if !(x > top.a && x < top.b) {
            floor = floor.min(top.bound);
            done.push(top);
            continue;
        }
        let fx = at(x, &mut evals, &mut best)?;
        heap.try_reserve(2).map_err(|_| Error::OutOfMemory)?;
        for q in [piece(top.a, x, top.fa, fx)?, piece(x, top.b, fx, top.fb)?] {
            heap.push(Piece { bound: q.bound.max(top.bound), ..q });
        }
    }
    let upper = p(best.1).add(err).hi;
    let lower = heap.peek().map_or(f64::INFINITY, |t| t.bound).min(floor);
    done.extend(heap);
    done.sort_by(|u, v| u.a.total_cmp(&v.a));
    let mut candidates: Vec<(f64, f64)> = Vec::new();
    for q in done.iter().filter(|q| q.bound <= upper) {
        // where both cones stay at or below `upper`
        let cut = |v: f64| {
            let d = p(v).sub(err).sub(p(upper));
            if d.lo <= 0.0 {
                0.0
            } else {
                d.div(li).map_or(0.0, |t| t.lo)
            }
        };
        let u = p(q.a).add(p(cut(q.fa))).lo.max(q.a);
        let v = p(q.b).sub(p(cut(q.fb))).hi.min(q.b);
        if u > v {
            continue;
        }
        match candidates.last_mut() {
            Some(c) if c.1 >= u => c.1 = c.1.max(v),
            _ => candidates.push((u, v)),
        }
    }
    Ok(PiyavskiiResult {
        x: best.0,
        f: best.1,
        lower,
        upper,
        evals,
        converged: p(upper).sub(p(lower)).hi <= opts.tol,
        candidates,
        claim: Claim::Enclosure,
    })
}
