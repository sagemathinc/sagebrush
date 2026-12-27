//! Interval branch and bound for an expression: a proved enclosure of the
//! global minimum and boxes that contain every global minimiser.

use crate::direct::{direct, DirectOptions};
use crate::iv::Iv;
use crate::local::{polish, LocalOptions};
use crate::tape::Tape;
use crate::{check_box, fraction, Claim, Error};
use std::cmp::Ordering;
use std::collections::BinaryHeap;

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct CertifiedOptions {
    /// Wanted width of the enclosure of the minimum (>= 0).
    pub f_tol: f64,
    /// Wanted width of the boxes, as a fraction of each side, in (0, 1].
    pub x_tol: f64,
    /// Never more than this many boxes are examined (1 <= max_boxes).
    pub max_boxes: usize,
    /// Evaluations in doubles spent on a good starting point (0: only the centre).
    pub start_evals: usize,
    /// Use the first-order tests (mean value form, monotonicity).
    pub first_order: bool,
    /// Use the second-order test (concavity along an axis; needs `first_order`).
    pub second_order: bool,
    /// Return the boxes thrown away, with the reason, up to this many.
    pub keep_discarded: usize,
}
impl Default for CertifiedOptions {
    fn default() -> Self {
        CertifiedOptions {
            f_tol: 1e-8,
            x_tol: 1e-4,
            max_boxes: 1_000_000,
            start_evals: 2_000,
            first_order: true,
            second_order: false,
            keep_discarded: 0,
        }
    }
}

/// Why a box (or all of it but a face that was kept) holds no global minimiser.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Reason {
    /// f is defined nowhere in it.
    Undefined,
    /// Its lower bound is above a value of f.
    Bound,
    /// f is strictly monotone along this variable.
    Monotone(usize),
    /// f is strictly concave along this variable.
    Concave(usize),
}

#[derive(Clone, Debug, PartialEq)]
pub struct Discarded {
    pub lo: Vec<f64>,
    pub hi: Vec<f64>,
    pub reason: Reason,
}

#[derive(Clone, Debug, PartialEq)]
pub struct KeptBox {
    pub lo: Vec<f64>,
    pub hi: Vec<f64>,
    /// f >= bound on the box, where it is defined.
    pub bound: f64,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum CertifiedStop {
    /// Both tolerances met.
    Converged,
    /// Every box left has either met the tolerances or cannot be cut further in doubles.
    Resolution,
    /// `max_boxes` examined; the result is valid but wider than asked.
    Budget,
    /// f is defined nowhere in the box: lower = upper = +infinity and no boxes.
    Undefined,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Certified {
    /// lower <= inf f <= upper over the points of the box where f is defined.
    pub lower: f64,
    pub upper: f64,
    /// A point with f(x) <= upper, proved; empty if none was found (then upper = +infinity).
    pub x: Vec<f64>,
    /// Every global minimiser is in one of them.  Lowest bound first.
    pub boxes: Vec<KeptBox>,
    pub stop: CertifiedStop,
    /// Boxes examined, and how many were thrown away (or cut to a face) by each test.
    pub examined: usize,
    pub by_undefined: usize,
    pub by_bound: usize,
    pub by_monotone: usize,
    pub by_concave: usize,
    /// The first `keep_discarded` of them.  Together with `boxes` the full list covers the search box.
    pub discarded: Vec<Discarded>,
    pub claim: Claim,
}

struct Job {
    bound: f64,
    id: usize,
    x: Vec<Iv>,
    /// The variable to cut next.
    cut: usize,
}
impl Ord for Job {
    fn cmp(&self, o: &Self) -> Ordering {
        o.bound.total_cmp(&self.bound).then(o.id.cmp(&self.id))
    }
}
impl PartialOrd for Job {
    fn partial_cmp(&self, o: &Self) -> Option<Ordering> {
        Some(self.cmp(o))
    }
}
impl PartialEq for Job {
    fn eq(&self, o: &Self) -> bool {
        self.cmp(o) == Ordering::Equal
    }
}
impl Eq for Job {}

struct Search<'a> {
    tape: &'a Tape,
    lo: &'a [f64],
    hi: &'a [f64],
    opts: &'a CertifiedOptions,
    heap: BinaryHeap<Job>,
    out: Certified,
    ids: usize,
    v: Vec<Iv>,
    adj: Vec<Iv>,
    g: Vec<Iv>,
    d: Vec<(Iv, Iv)>,
}

impl Search<'_> {
    /// Tries x as a better upper bound, in interval arithmetic.
    fn try_point(&mut self, x: &[f64]) -> Option<Iv> {
        let p: Vec<Iv> = x.iter().map(|&t| Iv::point(t)).collect();
        let mut v = std::mem::take(&mut self.v);
        let e = self.tape.enclose_into(&p, &mut v);
        self.v = v;
        let e = e.filter(|e| e.defined)?;
        if e.range.hi < self.out.upper {
            self.out.upper = e.range.hi;
            self.out.x = x.to_vec();
        }
        Some(e.range)
    }

    fn discard(&mut self, x: &[Iv], reason: Reason) -> Result<(), Error> {
        match reason {
            Reason::Undefined => self.out.by_undefined += 1,
            Reason::Bound => self.out.by_bound += 1,
            Reason::Monotone(_) => self.out.by_monotone += 1,
            Reason::Concave(_) => self.out.by_concave += 1,
        }
        if self.out.discarded.len() < self.opts.keep_discarded {
            self.out.discarded.try_reserve(1).map_err(|_| Error::OutOfMemory)?;
            let (lo, hi) = (x.iter().map(|t| t.lo).collect(), x.iter().map(|t| t.hi).collect());
            self.out.discarded.push(Discarded { lo, hi, reason });
        }
        Ok(())
    }

    /// The faces of x_i in this box that lie on the boundary of the search box.
    fn faces(&self, x: &[Iv], i: usize, low: bool, high: bool) -> Vec<Vec<Iv>> {
        let mut r = Vec::new();
        for (want, t, edge) in [(low, x[i].lo, self.lo[i]), (high, x[i].hi, self.hi[i])] {
            if want && t == edge {
                let mut y = x.to_vec();
                y[i] = Iv::point(t);
                r.push(y);
            }
        }
        r
    }

    fn queue(&mut self, x: Vec<Iv>, bound: f64, cut: usize) -> Result<(), Error> {
        self.heap.try_reserve(1).map_err(|_| Error::OutOfMemory)?;
        self.ids += 1;
        self.heap.push(Job { bound, id: self.ids, x, cut });
        Ok(())
    }

    /// Examines a box and the faces it is cut to: each is thrown away, cut
    /// to faces, or queued.  What the budget does not reach is queued
    /// unexamined, with the bound of the box it comes from.
    fn examine(&mut self, x: Vec<Iv>, parent: f64, cancel: &mut dyn FnMut() -> bool) -> Result<(), Error> {
        let mut todo = vec![(x, parent)];
        'boxes: while let Some((x, parent)) = todo.pop() {
            if self.out.examined >= self.opts.max_boxes {
                let cut = self.widest(&x);
                self.queue(x, parent, cut)?;
                continue;
            }
            if cancel() {
                return Err(Error::Cancelled);
            }
            self.out.examined += 1;
            let mut v = std::mem::take(&mut self.v);
            let e = self.tape.enclose_into(&x, &mut v);
            self.v = v;
            let Some(e) = e else {
                self.discard(&x, Reason::Undefined)?;
                continue;
            };
            let mut bound = e.range.lo.max(parent);
            if bound > self.out.upper {
                self.discard(&x, Reason::Bound)?;
                continue;
            }
            let n = x.len();
            let mut cut = None;
            if self.opts.first_order && e.lipschitz {
                let (mut g, mut adj) = (std::mem::take(&mut self.g), std::mem::take(&mut self.adj));
                self.tape.gradient_into(&self.v, &mut adj, &mut g);
                (self.g, self.adj) = (g, adj);
                for i in 0..n {
                    let gi = self.g[i];
                    if x[i].lo < x[i].hi && !gi.contains(0.0) {
                        let f = self.faces(&x, i, gi.lo > 0.0, gi.hi < 0.0);
                        self.discard(&x, Reason::Monotone(i))?;
                        todo.extend(f.into_iter().map(|y| (y, bound)));
                        continue 'boxes;
                    }
                }
                if self.opts.second_order && e.smooth {
                    let mut d = std::mem::take(&mut self.d);
                    let hit = (0..n).find(|&i| x[i].lo < x[i].hi && self.tape.curvature_from(&self.v, i, &mut d).hi < 0.0);
                    self.d = d;
                    if let Some(i) = hit {
                        let f = self.faces(&x, i, true, true);
                        self.discard(&x, Reason::Concave(i))?;
                        todo.extend(f.into_iter().map(|y| (y, bound)));
                        continue 'boxes;
                    }
                }
                // the mean value form around the middle
                let c: Vec<f64> = x.iter().map(|t| t.mid()).collect();
                if let Some(mut m) = self.try_point(&c) {
                    let mut most = 0.0;
                    for i in 0..n {
                        let t = self.g[i].mul(x[i].sub(Iv::point(c[i])));
                        m = m.add(t);
                        let w = t.width();
                        if w > most {
                            most = w;
                            cut = Some(i);
                        }
                    }
                    bound = bound.max(m.lo);
                }
                if bound > self.out.upper {
                    self.discard(&x, Reason::Bound)?;
                    continue;
                }
            } else {
                let c: Vec<f64> = x.iter().map(|t| t.mid()).collect();
                self.try_point(&c);
            }
            let cut = cut.unwrap_or_else(|| self.widest(&x));
            self.queue(x, bound, cut)?;
        }
        Ok(())
    }

    /// The share of side i that the box covers.
    fn share(&self, x: &[Iv], i: usize) -> f64 {
        fraction(x[i].lo, x[i].hi, self.lo[i], self.hi[i])
    }
    fn widest(&self, x: &[Iv]) -> usize {
        let mut b = 0;
        for i in 1..x.len() {
            if self.share(x, i) > self.share(x, b) {
                b = i;
            }
        }
        b
    }
}

fn keep(kept: &mut Vec<Job>, job: Job) -> Result<(), Error> {
    kept.try_reserve(1).map_err(|_| Error::OutOfMemory)?;
    kept.push(job);
    Ok(())
}

/// Encloses the global minimum of the expression over [lo, hi], and all its minimisers.
pub fn certified(
    tape: &Tape,
    lo: &[f64],
    hi: &[f64],
    opts: &CertifiedOptions,
    cancel: &mut dyn FnMut() -> bool,
) -> Result<Certified, Error> {
    check_box(lo, hi)?;
    tape.check()?;
    if tape.nvars() != lo.len() {
        return Err(Error::Shape);
    }
    if !(opts.f_tol >= 0.0) {
        return Err(Error::BadOption("f_tol"));
    }
    if !(opts.x_tol > 0.0 && opts.x_tol <= 1.0) {
        return Err(Error::BadOption("x_tol"));
    }
    if opts.max_boxes == 0 {
        return Err(Error::BadOption("max_boxes"));
    }
    let whole: Vec<Iv> = lo.iter().zip(hi).map(|(&a, &b)| Iv { lo: a, hi: b }).collect();
    let mut s = Search {
        tape,
        lo,
        hi,
        opts,
        heap: BinaryHeap::new(),
        out: Certified {
            lower: f64::INFINITY,
            upper: f64::INFINITY,
            x: Vec::new(),
            boxes: Vec::new(),
            stop: CertifiedStop::Converged,
            examined: 0,
            by_undefined: 0,
            by_bound: 0,
            by_monotone: 0,
            by_concave: 0,
            discarded: Vec::new(),
            claim: Claim::Enclosure,
        },
        ids: 0,
        v: Vec::new(),
        adj: Vec::new(),
        g: vec![Iv::ZERO; lo.len()],
        d: Vec::new(),
    };
    // a good point first: the searches without certificate, then a proof of its value
    if opts.start_evals > 0 {
        let mut f = |x: &[f64]| tape.eval(x);
        let half = opts.start_evals.div_ceil(2);
        let o = DirectOptions { max_evals: half, ..DirectOptions::locally_biased() };
        let found = match direct(&mut f, lo, hi, &o, cancel) {
            Ok(r) => {
                let l = LocalOptions { step: r.side.clamp(1e-10, 0.5), step_tol: 1e-10, max_evals: half };
                polish(&mut f, lo, hi, &r.x, &l, cancel).map(|p| vec![r.x, p.x])
            }
            Err(e) => Err(e),
        };
        match found {
            Ok(xs) => xs.iter().for_each(|x| {
                s.try_point(x);
            }),
            Err(Error::NoFeasiblePoint(_)) => {}
            Err(e) => return Err(e),
        }
    }
    s.examine(whole, f64::NEG_INFINITY, cancel)?;
    let mut kept: Vec<Job> = Vec::new();
    let mut stop = CertifiedStop::Converged;
    while let Some(job) = s.heap.pop() {
        if cancel() {
            return Err(Error::Cancelled);
        }
        if job.bound > s.out.upper {
            s.discard(&job.x, Reason::Bound)?;
            continue;
        }
        let gap = Iv::point(s.out.upper).sub(Iv::point(job.bound)).hi;
        let widest = s.widest(&job.x);
        let narrow = s.share(&job.x, widest) <= opts.x_tol;
        let f_done = gap <= opts.f_tol;
        if f_done && narrow {
            keep(&mut kept, job)?;
            continue;
        }
        if s.out.examined >= opts.max_boxes {
            stop = CertifiedStop::Budget;
            keep(&mut kept, job)?;
            break;
        }
        // cut where the form is loosest; for narrow boxes only, along the widest side
        let splits = |i: usize| {
            let m = job.x[i].mid();
            (m > job.x[i].lo && m < job.x[i].hi).then_some((i, m))
        };
        let first = if f_done || s.share(&job.x, job.cut) < 1e-3 * s.share(&job.x, widest) { widest } else { job.cut };
        let Some((i, m)) = splits(first).or_else(|| splits(widest)).or_else(|| (0..lo.len()).find_map(splits)) else {
            stop = CertifiedStop::Resolution;
            keep(&mut kept, job)?;
            continue;
        };
        let (mut a, mut b) = (job.x.clone(), job.x);
        a[i].hi = m;
        b[i].lo = m;
        s.examine(a, job.bound, cancel)?;
        s.examine(b, job.bound, cancel)?;
    }
    let queued = std::mem::take(&mut s.heap);
    kept.try_reserve(queued.len()).map_err(|_| Error::OutOfMemory)?;
    kept.extend(queued);
    kept.sort_by(|a, b| a.bound.total_cmp(&b.bound).then(a.id.cmp(&b.id)));
    // `upper` may have come down since a box was kept or queued: that box goes the way of all others
    let cut = kept.partition_point(|j| j.bound <= s.out.upper);
    for job in kept.drain(cut..) {
        s.discard(&job.x, Reason::Bound)?;
    }
    let mut out = s.out;
    out.lower = kept.first().map_or(out.upper, |j| j.bound);
    out.boxes = kept
        .into_iter()
        .map(|j| KeptBox { lo: j.x.iter().map(|t| t.lo).collect(), hi: j.x.iter().map(|t| t.hi).collect(), bound: j.bound })
        .collect();
    out.stop = if out.boxes.is_empty() && out.x.is_empty() { CertifiedStop::Undefined } else { stop };
    Ok(out)
}
