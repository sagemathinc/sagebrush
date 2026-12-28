//! All subintervals at once (Shampine 2008, section 3), with the differences listed in SPEC.md
use crate::path::Path;
use crate::rule::{G7, K15, X15};
use crate::value::{Point, Value};
use crate::{Error, Integral, Status, VALUES_MAX};

/// Values in one call of the integrand, if there is more than one subinterval: more at once is no faster, and takes memory
const CALL_VALUES: usize = 1 << 18;

pub struct Settings {
    pub abs_tol: f64,
    pub rel_tol: f64,
    pub max_intervals: usize,
    /// components of the integrand
    pub dim: usize,
    /// the first so many are tested; the rest are only integrated
    pub tested: usize,
}

/// A sum with a running correction (Ogita, Rump and Oishi 2005, Algorithm 4.1)
#[derive(Clone, Copy, Default)]
pub struct Sum<V> {
    s: V,
    c: V,
}
impl<V> Sum<V> {
    pub fn add<P>(&mut self, x: V)
    where
        V: Value<P>,
    {
        let (s, c) = self.s.two_sum(x);
        self.s = s;
        self.c = self.c.plus(c);
    }
    pub fn get<P>(&self) -> V
    where
        V: Value<P>,
    {
        self.s.plus(self.c)
    }
}

type Piece = (u32, f64, f64);
/// f(x, share, y): `share` is what an error of 1 at x may weigh: 1/(total length of t * |dx/dt|)
pub type Integrand<'a, P, V> = &'a mut dyn FnMut(&[P], &[f64], &mut [V]) -> Result<(), Error>;

pub fn run<P: Point, V: Value<P>>(f: Integrand<'_, P, V>, path: &Path<P>, set: &Settings, cancel: &dyn Fn() -> bool) -> Result<Integral<V>, Error> {
    let dim = set.dim;
    let most = VALUES_MAX / dim;
    if path.start.len() > most {
        return Err(Error::TooLarge);
    }
    let mut out = Integral { q: vec![V::default(); dim], err: 0.0, errs: vec![0.0; dim], status: Status::Converged, intervals: 0, calls: 0, evals: 0 };
    if path.start.is_empty() {
        return Ok(out);
    }
    let limit = set.max_intervals.min(most);
    let mut open: Vec<Piece> = path.start.clone();
    // (kept to be opened again, which `limit` allows for so many only: beyond that they are counted)
    let (mut closed, mut count): (Vec<Piece>, usize) = (Vec::new(), 0);
    let (mut q0, mut e0) = (vec![Sum::<V>::default(); dim], vec![Sum::<f64>::default(); dim]);
    let (mut first, mut short_part) = (true, false);
    // every subinterval is in `open`, tested against one tolerance
    let mut all = true;
    loop {
        let Some((qs, es)) = panels(f, path, &open, dim, &mut out, cancel, first)? else {
            out.status = Status::NonFinite;
            break;
        };
        let (mut q, mut e) = (q0.clone(), e0.clone());
        for i in 0..open.len() {
            for c in 0..dim {
                q[c].add(qs[i * dim + c]);
                Sum::<f64>::add::<f64>(&mut e[c], es[i * dim + c]);
            }
        }
        let (q, e): (Vec<V>, Vec<f64>) = (q.iter().map(|s| s.get()).collect(), e.iter().map(|s| s.get::<f64>()).collect());
        // (|q| too: of a complex number with finite parts it can overflow, and the tolerance with it)
        if q.iter().any(|v| !v.abs().is_finite()) || e.iter().any(|v| !v.is_finite()) {
            if first {
                return Err(Error::NonFinite { at: path.legs[0].at(open[0].2).0.parts() });
            }
            out.status = Status::NonFinite;
            break;
        }
        let tol: Vec<f64> = q[..set.tested].iter().map(|v| set.abs_tol.max(set.rel_tol * v.abs())).collect();
        out.q = q;
        out.errs = e;
        if first {
            short_part = open.iter().enumerate().any(|(i, p)| path.legs[p.0 as usize].short && (0..set.tested).any(|c| qs[i * dim + c].abs() > tol[c]));
        }
        first = false;
        let done = if short_part { Status::Short } else { Status::Converged };
        if tol.iter().zip(&out.errs).all(|(t, e)| e <= t) {
            out.status = done;
            break;
        }
        let mut split: Vec<Piece> = Vec::new();
        let mut shorts = false;
        for (i, p) in open.iter().enumerate() {
            let share = (p.2 - p.1) / path.total;
            let pass = (0..set.tested).all(|c| es[i * dim + c] <= tol[c] * share);
            let short = !pass && path.legs[p.0 as usize].too_short(p.1, p.2);
            shorts |= short;
            if pass || short {
                count += 1;
                if count <= limit {
                    closed.push(*p);
                } else {
                    closed = Vec::new();
                }
                for c in 0..dim {
                    q0[c].add(qs[i * dim + c]);
                    Sum::<f64>::add::<f64>(&mut e0[c], es[i * dim + c]);
                }
            } else {
                split.push(*p);
            }
        }
        if split.is_empty() {
            if all {
                // all pass: the shares add up to 1 but for rounding
                let near = tol.iter().zip(&out.errs).all(|(t, e)| *e <= t * (1.0 + 1e-10));
                out.status = if shorts || !near { Status::Short } else { done };
                break;
            }
            if count > limit {
                out.status = Status::IntervalLimit { needed: count };
                break;
            }
            open = std::mem::take(&mut closed);
            count = 0;
            q0 = vec![Sum::default(); dim];
            e0 = vec![Sum::default(); dim];
            all = true;
            continue;
        }
        if 2 * split.len() > limit {
            out.status = Status::IntervalLimit { needed: 2 * split.len() };
            break;
        }
        all = false;
        open.clear();
        for (k, lo, hi) in split {
            let mid = lo + (hi - lo) * 0.5;
            open.push((k, lo, mid));
            open.push(path.home((k, mid, hi)));
        }
    }
    out.err = out.errs[..set.tested].iter().fold(0.0, |a, b| a.max(*b));
    if path.reversed {
        out.q.iter_mut().for_each(|v| *v = V::default().minus(*v));
    }
    Ok(out)
}

type Sums<V> = (Vec<V>, Vec<f64>);
/// The Kronrod sums and |Kronrod - Gauss| of all pieces; None: a value was not finite (an error in the first step)
fn panels<P: Point, V: Value<P>>(
    f: Integrand<'_, P, V>,
    path: &Path<P>,
    open: &[Piece],
    dim: usize,
    out: &mut Integral<V>,
    cancel: &dyn Fn() -> bool,
    first: bool,
) -> Result<Option<Sums<V>>, Error> {
    let n = open.len();
    let (mut qs, mut es) = (Vec::with_capacity(n * dim), Vec::with_capacity(n * dim));
    let chunk = (CALL_VALUES / (15 * dim)).max(1);
    let (mut x, mut slope, mut share, mut y) = (Vec::new(), Vec::new(), Vec::new(), Vec::new());
    for part in open.chunks(chunk) {
        if cancel() {
            return Err(Error::Cancelled);
        }
        x.clear();
        slope.clear();
        share.clear();
        for &(k, lo, hi) in part {
            let leg = &path.legs[k as usize];
            let (mid, half) = (lo + (hi - lo) * 0.5, (hi - lo) * 0.5);
            for t in X15 {
                let (p, s) = leg.at(mid + half * t);
                x.push(p);
                slope.push(s);
                share.push(1.0 / (path.total * leg.fac.size() * s));
            }
        }
        y.clear();
        y.reserve_exact(x.len() * dim);
        y.resize(x.len() * dim, V::default());
        out.calls += 1;
        out.evals += x.len() as u64;
        out.intervals += part.len() as u64;
        match f(&x, &share, &mut y) {
            // an inner integral was infinite or NaN in its own first step: for this one it is a value like any other
            Err(Error::NonFinite { .. }) if !first => return Ok(None),
            r => r?,
        }
        for (i, &(k, lo, hi)) in part.iter().enumerate() {
            let leg = &path.legs[k as usize];
            for c in 0..dim {
                let (mut kr, mut ga) = (V::default(), V::default());
                for j in 0..15 {
                    let v = y[(15 * i + j) * dim + c];
                    // (0 at a point where dx/dt is infinite is 0)
                    let v = if v.is_zero() { V::default() } else { v.scale(slope[15 * i + j]) };
                    if !v.finite() {
                        return if first { Err(Error::NonFinite { at: x[15 * i + j].parts() }) } else { Ok(None) };
                    }
                    kr = kr.plus(v.scale(K15[j]));
                    if j % 2 == 1 {
                        ga = ga.plus(v.scale(G7[j / 2]));
                    }
                }
                let half = (hi - lo) * 0.5;
                qs.push(kr.scale(half).times(leg.fac));
                es.push(kr.minus(ga).abs() * half * leg.fac.size());
            }
        }
    }
    Ok(Some((qs, es)))
}
