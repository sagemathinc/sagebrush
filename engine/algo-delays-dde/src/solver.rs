//! The integration: pieces between breaks, steps, error control, events.

use crate::dense::{cubic, Store};
use crate::events::{crosses, locate};
use crate::past::{Ctx, Current, Past};
use crate::tableau::{B, E as EW, E2};
use crate::tree::{build, close, same, Failed, Point};
use crate::{Error, Event, Events, History, Norm, Options, Problem, Rest, Rhs, Solution, Stats, Status};

/// The change between two sweeps, in the error norm, that ends them. If every further sweep at least halves the change,
/// it bounds the distance R to the solution of the implicit formula. The pair's error estimate is then off by at most 27/32 R.
/// Steps aim at an estimate of 0.9^3, and 0.9^3 + (27/32 + 1) R <= 1 for R <= 0.147; 1/8 is the power of 2 below
/// (that rounding is our choice). The second estimate has no bound in R: examples/settled.rs measures it. SPEC.md, Method 4.
const SETTLED: f64 = 1.0 / 8.0;
/// Our choice (RESULTS.md: from 3 on the work hardly depends on it): a first change of one tolerance that is halved each time gets down to
/// SETTLED in exactly this many sweeps (1, 1/2, 1/4, 1/8). Whatever is slower gets a shorter step.
const SWEEPS: usize = 4;
/// The smallest step in units of `spacing(a)`. A stage time is rounded by at most 1/2 unit. In a step of 4 units, whose
/// closest stages are 1 unit apart, a stage is then still at least as near to its own place as to its neighbour's. A
/// rest longer than the smallest step may be halved, so the smallest step is twice that. SPEC.md, Method 5.
const LEAST: f64 = 8.0;

/// At least the distance from t to the next double away from 0 (next to 0 doubles are 5e-324 apart).
fn spacing(t: f64) -> f64 {
    (f64::EPSILON * t.abs()).max(f64::from_bits(1))
}

/// Calls the user's function (right-hand side or events) at time t; `shown` is the t it is told.
fn call<E>(f: &mut Rhs<E>, ctx: &mut Ctx<E>, z: &mut [f64], t: f64, shown: f64, y: &[f64], out: &mut [f64]) -> Result<(), Error<E>> {
    use crate::past::Source;
    match f {
        Rhs::Lagged(f) => {
            for (j, zj) in z.chunks_exact_mut(ctx.n).enumerate() {
                ctx.lag(t, j, zj)?;
            }
            f(shown, y, z, out).map_err(Error::User)
        }
        Rhs::Past(f) => {
            let mut past = Past { from: ctx, t, error: None };
            let r = f(shown, y, &mut past, out);
            if let Some(e) = past.error {
                return Err(e);
            }
            r.map_err(Error::User)?;
            ctx.future.map_or(Ok(()), |(t, s)| Err(Error::Future { t, s }))
        }
    }
}

struct Weights<'o> {
    norm: Norm,
    rtol: f64,
    atol: &'o [f64],
}

impl Weights<'_> {
    /// The norm of e for a step from y to w. An e_i = 0 counts 0 even if its tolerance is 0.
    fn of(&self, e: impl Iterator<Item = f64> + Clone, y: &[f64], w: &[f64]) -> f64 {
        let ratio = |e: f64, tol: f64| if e == 0.0 { 0.0 } else { (e / tol).abs() };
        let atol = |i: usize| self.atol[i.min(self.atol.len() - 1)];
        let big = |i: usize| y[i].abs().max(w[i].abs());
        // (f64::max would drop a NaN)
        let worse = |a: f64, b: f64| if b > a || b.is_nan() { b } else { a };
        match self.norm {
            Norm::Max => e.enumerate().fold(0.0, |m, (i, e)| worse(m, ratio(e, (self.rtol * big(i)).max(atol(i))))),
            Norm::Two => ratio(two(e), (self.rtol * two(y.iter().copied()).max(two(w.iter().copied()))).max(atol(0))),
            Norm::Rms => two(e.enumerate().map(|(i, e)| ratio(e, atol(i) + self.rtol * big(i)))) / (y.len() as f64).sqrt(),
        }
    }
}

/// The Euclidean norm: everything is divided by the largest magnitude first, so no square overflows.
fn two(v: impl Iterator<Item = f64> + Clone) -> f64 {
    let mut top = 0.0f64;
    for x in v.clone() {
        if !x.is_finite() {
            return x.abs();
        }
        top = top.max(x.abs());
    }
    if top == 0.0 { 0.0 } else { top * v.map(|x| (x / top).powi(2)).sum::<f64>().sqrt() }
}

/// Values and slopes above this could overflow in the interpolant: they count as not finite.
const HUGE: f64 = 1e300;

fn usable(v: &[f64], h: f64) -> bool {
    v.iter().all(|x| x.abs() <= HUGE && (x * h).abs() <= HUGE)
}

fn finite(v: &[f64]) -> bool {
    v.iter().all(|x| x.is_finite())
}

/// The numbers kept for this many events and the steps so far, with `more` steps to come.
fn stored(s: &Store, events: usize, more: usize) -> usize {
    events.saturating_mul(s.n + 2).saturating_add((s.t.len() + more).saturating_mul(4 * s.n + 3))
}

fn validate<E>(p: &Problem<E>, o: &Options) -> Result<(), &'static str> {
    let n = p.n;
    let bad = |c: bool, m: &'static str| if c { Err(m) } else { Ok(()) };
    bad(n == 0, "no equations")?;
    bad(!(p.t0.is_finite() && p.tf.is_finite() && p.tf > p.t0 && (p.tf - p.t0).is_finite()), "tf must be greater than t0, both finite")?;
    let small = 100.0 * f64::EPSILON * p.t0.abs().max(p.tf.abs());
    bad(p.lags.iter().any(|l| !(l.is_finite() && *l > 0.0)), "lags must be positive and finite")?;
    bad(p.lags.iter().any(|&l| l <= small), "a lag is too small to tell t - lag from t")?;
    bad(n.checked_mul(p.lags.len().saturating_add(16)).is_none_or(|k| k > o.max_stored), "n (lags + 16) is more than max_stored")?;
    if let History::Constant(c) = &p.history {
        bad(c.len() != n, "the constant history must have n entries")?;
    }
    bad(o.y0.as_ref().is_some_and(|y| y.len() != n), "y0 must have n entries")?;
    bad(!(o.rtol >= 0.0 && o.rtol.is_finite()), "rtol must be >= 0")?;
    bad(o.atol.len() != 1 && (o.atol.len() != n || o.norm == Norm::Two), "atol must have 1 or n entries (1 for Norm::Two)")?;
    bad(!o.atol.iter().all(|a| *a >= 0.0 && a.is_finite()), "atol must be >= 0")?;
    bad(o.rtol == 0.0 && o.atol.contains(&0.0), "rtol and atol are both 0")?;
    bad(o.max_step.is_some_and(|h| !(h > 0.0)), "max_step must be positive")?;
    bad(o.initial_step.is_some_and(|h| !(h > 0.0)), "initial_step must be positive")?;
    bad(o.jumps.iter().any(|j| !j.t.is_finite()), "jumps must be finite")?;
    if let Some(e) = &p.events {
        bad(e.terminal.len() != e.direction.len(), "terminal and direction must have one entry for each event function")?;
        bad(e.terminal.len() > o.max_stored, "too many event functions")?;
    }
    if let Some(s) = &p.prior {
        bad(s.n() != n, "the prior solution has another number of equations")?;
        match &s.rest {
            None => bad(!(p.t0 >= s.start() && p.t0 <= s.end()), "t0 is not in the prior solution's range")?,
            Some(r) => bad(!(p.t0 <= r.a && r.a < p.tf && r.g.len() == p.events.as_ref().map_or(0, |e| e.terminal.len())), "the paused run is of another problem")?,
        }
    }
    Ok(())
}

/// Solves the problem. A run that ends early for a numerical reason is Ok, with the status saying so; Err is for
/// wrong arguments and for what the user's functions return.
pub fn solve<E>(mut f: Rhs<'_, E>, p: Problem<'_, E>, o: &Options) -> Result<Solution, Error<E>> {
    validate(&p, o).map_err(Error::Input)?;
    let Problem { n, lags, history, t0, tf, mut prior, events, mut on_step, stop } = p;
    let mut never = || false;
    let cancelled: &mut dyn FnMut() -> bool = match stop {
        Some(s) => s,
        None => &mut never,
    };
    let m = lags.len();
    // (a paused run: its loop goes on where it was)
    let mut rest = prior.as_mut().and_then(|s| s.rest.take());
    let mut stats = prior.as_ref().filter(|_| rest.is_some()).map_or(Stats::default(), |s| s.stats);
    let rtol = if o.rtol > 0.0 && o.rtol < 100.0 * f64::EPSILON {
        stats.rtol_raised = true;
        100.0 * f64::EPSILON
    } else {
        o.rtol
    };
    let w = Weights { norm: o.norm, rtol, atol: &o.atol };

    // (`carried`: the prior solution's value at t0, from the right: what a run without y0 continues)
    let mut carried = None;
    let (mut store, old_breaks, mut found) = match prior {
        Some(s) if rest.is_some() => (s.store, s.breaks, s.events),
        Some(mut s) => {
            let mut v = vec![f64::NAN; n];
            s.store.eval(t0, false, &mut 0, Some(&mut v), None);
            carried = Some(v);
            s.store.cut(t0);
            s.breaks.retain(|b| b.t <= t0);
            s.events.retain(|e| e.t <= t0);
            (s.store, s.breaks, s.events)
        }
        None => (Store::new(n, t0), Vec::new(), Vec::new()),
    };

    // The start value, and whether y jumps at t0.
    let fresh = store.t.is_empty();
    let resumed = rest.is_some();
    let root = Point::new(store.root, 0, 2);
    for j in o.jumps.iter().filter(|j| j.order == 0 && j.t <= root.t && close(&root, &Point::new(j.t, 0, 1))) {
        store.phi_end = store.phi_end.min(j.t.next_down());
    }
    let mut ctx = Ctx {
        n,
        lags: lags.to_vec(),
        history,
        history_calls: stats.history_calls,
        store: Store::new(n, t0),
        range: vec![(f64::NEG_INFINITY, f64::INFINITY); m],
        hints: vec![0; m + 1],
        cur: Current { a: t0, b: t0, y: vec![0.0; n], k: vec![0.0; n], y1: vec![0.0; n], k1: vec![0.0; n] },
        implicit: false,
        future: None,
    };
    // The value from the left, and the one the run starts with.
    let mut y = vec![f64::NAN; n];
    let mut order0 = 1;
    let mut breaks;
    if let Some(r) = &mut rest {
        std::mem::swap(&mut y, &mut r.y);
        ctx.store = store;
        breaks = old_breaks;
    } else {
        if fresh {
            ctx.phi(t0, &mut y)?;
        } else {
            store.eval(t0, true, &mut 0, Some(&mut y), None);
        }
        if let Some(v) = o.y0.clone().or(carried) {
            if v != y {
                order0 = 0;
            }
            y = v;
        }
        if !finite(&y) {
            return Err(Error::Input("the start value is not finite"));
        }
        // (kept only if the run makes no step; the slope follows with the first call of f)
        store.tail = Some((y.clone(), vec![f64::NAN; n]));
        ctx.store = store;

        // Breaks, and the pieces between them.
        let mut seeds = vec![Point::new(t0, order0, 2)];
        seeds.extend(old_breaks.iter().map(|b| Point::new(b.t, b.order, 1)));
        seeds.extend(o.jumps.iter().filter(|j| j.order <= 3).map(|j| Point::new(j.t, if j.t > t0 { j.order.max(1) } else { j.order }, 1)));
        breaks = build(seeds, lags, t0, tf, o.max_breaks, &mut *cancelled).map_err(|e| match e {
            Failed::TooMany => Error::TooManyBreaks,
            Failed::Cancelled => Error::Cancelled,
        })?;
    }
    let sides: Vec<f64> = breaks.iter().filter(|b| b.order <= 2).map(|b| b.t).collect();
    let mut ends: Vec<(f64, u8)> = breaks.iter().filter(|b| b.t > t0).map(|b| (b.t, b.order)).collect();
    if ends.last().is_none_or(|e| e.0 < tf) {
        ends.push((tf, 3));
    }
    let mut declared: Vec<f64> = o.jumps.iter().map(|j| j.t).filter(|&t| t >= t0).collect();
    declared.sort_by(f64::total_cmp);
    let is_declared = |t: f64| declared.binary_search_by(|d| d.total_cmp(&t)).is_ok();

    let mut z = vec![0.0; n * m];
    let mut k = [vec![0.0; n], vec![0.0; n], vec![0.0; n], vec![0.0; n]];
    let mut ys = vec![0.0; n];
    let mut yn = vec![0.0; n];
    let (mut g, terminal, direction) = match events {
        Some(Events { g, terminal, direction }) => (Some(g), terminal, direction),
        None => (None, &[][..], &[][..]),
    };
    let ng = terminal.len();
    // g at the last mesh point; which event functions were 0 at t0 and wait for their direction: our decision (SPEC.md,
    // Method 6) is that the sign at the end of the first step says it
    let (mut ga, mut gb, mut gx) = (vec![0.0; ng], vec![0.0; ng], vec![0.0; ng]);
    let mut waiting: Vec<usize> = Vec::new();

    let hmax = o.max_step.unwrap_or((tf - t0) / 10.0);
    let mut h = 0.0f64;
    let mut a = t0;
    let mut a_order = order0;
    let mut attempts = 0usize;
    let mut status = Status::Done;
    let mut first = 0;
    if let Some(r) = rest.take() {
        (a, h, first, attempts, waiting) = (r.a, r.h, r.piece, r.attempts, r.waiting);
        (k[0], ga) = (r.k, r.g);
        if first >= ends.len() || a >= ends[first].0 {
            return Err(Error::Input("the paused run is of another problem"));
        }
    }
    let (steps_before, events_before) = (ctx.store.t.len(), found.len());
    if o.pause < usize::MAX {
        let steps = o.pause / (4 * n + 3) + 1;
        ctx.store.t.reserve_exact(steps);
        ctx.store.d.reserve_exact(4 * n * steps);
    }

    'run: for (piece, &(end, end_order)) in ends.iter().enumerate().skip(first) {
        let inside = resumed && piece == first;
        let start = if inside { if piece > 0 { ends[piece - 1].0 } else { t0 } } else { a };
        for (r, &l) in ctx.range.iter_mut().zip(lags) {
            // (the middle of the delayed piece decides between which two breaks all of it lies)
            let mid = (start - l) + 0.5 * (end - start);
            let i = sides.partition_point(|&s| s <= mid);
            *r = (if i > 0 { sides[i - 1] } else { f64::NEG_INFINITY }, sides.get(i).copied().unwrap_or(f64::INFINITY));
        }
        (ctx.cur.a, ctx.cur.b) = (a, end);
        ctx.cur.y.copy_from_slice(&y);
        // (the first guess for a value inside the first step: constant. Only an undeclared lag needs it.)
        ctx.cur.y1.copy_from_slice(&y);
        ctx.cur.k.fill(0.0);
        ctx.cur.k1.fill(0.0);
        let shown = if is_declared(a) { a.next_up() } else { a };
        if !inside && (piece == 0 || a_order <= 1 || is_declared(a)) {
            call(&mut f, &mut ctx, &mut z, a, shown, &y, &mut k[0])?;
            stats.f_calls += 1;
            if let Some(tail) = &mut ctx.store.tail {
                tail.1.copy_from_slice(&k[0]);
            }
            if !finite(&k[0]) {
                status = Status::NonFinite;
                break 'run;
            }
            if let (Some(g), true) = (&mut g, ng > 0) {
                call(g, &mut ctx, &mut z, a, shown, &y, &mut gx)?;
                stats.g_calls += 1;
                if gx.iter().any(|v| v.is_nan()) {
                    status = Status::NonFiniteEvent;
                    break 'run;
                }
                let mut stop = false;
                let mut hits: Vec<usize> = Vec::new();
                for i in 0..ng {
                    if piece == 0 && gx[i] == 0.0 {
                        if direction[i] == 0 { hits.push(i) } else { waiting.push(i) }
                    } else if piece > 0 && crosses(ga[i], gx[i], direction[i]) {
                        hits.push(i);
                        stop |= terminal[i];
                    }
                }
                if stored(&ctx.store, found.len() + hits.len(), 0) > o.max_stored {
                    status = Status::MemoryLimit;
                    break 'run;
                }
                found.extend(hits.into_iter().map(|i| Event { t: a, index: i, y: y.clone() }));
                ga.copy_from_slice(&gx);
                if stop {
                    status = Status::TerminalEvent;
                    break 'run;
                }
            }
        }
        if piece == 0 && !inside {
            h = match o.initial_step {
                Some(h) => h,
                None => {
                    // adapted from select_initial_step in SciPy 1.18.1, integrate/_ivp/common.py (BSD; PROVENANCE.md)
                    let d0 = w.of(y.iter().copied(), &y, &y);
                    let d1 = w.of(k[0].iter().copied(), &y, &y);
                    let h0 = if d0 >= 1e-5 && d1 >= 1e-5 && (d0 / d1).is_finite() { 0.01 * (d0 / d1) } else { 1e-6 };
                    let h0 = h0.min(end - a).min(hmax);
                    ys.iter_mut().zip(y.iter().zip(&k[0])).for_each(|(s, (y, k))| *s = y + h0 * k);
                    call(&mut f, &mut ctx, &mut z, a + h0, a + h0, &ys, &mut k[1])?;
                    stats.f_calls += 1;
                    let d2 = w.of(k[1].iter().zip(&k[0]).map(|(p, q)| p - q), &y, &y) / h0;
                    let d = d1.max(d2);
                    let h1 = if d <= 1e-15 { (h0 * 1e-3).max(1e-6) } else { (0.01 / d).cbrt() };
                    if h1.is_finite() && h1 > 0.0 && d2.is_finite() { h1.min(100.0 * h0) } else { h0 }
                }
            };
        }
        let mut retry = false;
        while a < end {
            if cancelled() {
                return Err(Error::Cancelled);
            }
            let taken = (ctx.store.t.len() - steps_before) * (4 * n + 3) + (found.len() - events_before) * (2 * n + 19);
            // (a step or an event was just added, so the last attempt wasn't a rejected one)
            if taken >= o.pause.max(1) {
                rest = Some(Rest { a, h, piece, attempts, y: y.clone(), k: k[0].clone(), g: ga.clone(), waiting: std::mem::take(&mut waiting) });
                status = Status::Paused;
                break 'run;
            }
            if attempts >= o.max_steps {
                status = Status::MaxSteps;
                break 'run;
            }
            attempts += 1;
            let least = LEAST * spacing(a);
            h = h.min(hmax).max(least);
            let left = end - a;
            let mut b = if h >= left { end } else if 2.0 * h > left { a + 0.5 * left } else { a + h };
            if !(b > a && b < end) {
                b = end;
            }
            let hs = b - a;
            let b_shown = if b == end && is_declared(b) { b.next_down() } else { b };

            // The first guess for the inside of the step: the last step's cubic, extrapolated.
            ctx.cur.b = b;
            ctx.cur.k.copy_from_slice(&k[0]);
            if a > start {
                let i = ctx.store.t.len() - 1;
                let v = ctx.store.step(i);
                cubic(v.t0, v.t1, [v.y0, v.yp0, v.y1, v.yp1], b, Some(&mut ctx.cur.y1), Some(&mut ctx.cur.k1));
            } else {
                ctx.cur.y1.iter_mut().zip(y.iter().zip(&k[0])).for_each(|(s, (y, k))| *s = y + hs * k);
                ctx.cur.k1.copy_from_slice(&k[0]);
            }

            let mut settled = false;
            let mut last = f64::INFINITY;
            let mut all_finite = true;
            for sweep in 0..SWEEPS {
                stats.sweeps += (sweep > 0) as usize;
                ctx.implicit = false;
                let (k1, rest) = k.split_at_mut(1);
                let (k2, rest) = rest.split_at_mut(1);
                let (k3, k4) = rest.split_at_mut(1);
                let (k1, k2, k3, k4) = (&k1[0], &mut k2[0], &mut k3[0], &mut k4[0]);
                for i in 0..n {
                    ys[i] = y[i] + 0.5 * hs * k1[i];
                }
                let t = a + 0.5 * hs;
                call(&mut f, &mut ctx, &mut z, t, t, &ys, k2)?;
                for i in 0..n {
                    ys[i] = y[i] + 0.75 * hs * k2[i];
                }
                let t = a + 0.75 * hs;
                call(&mut f, &mut ctx, &mut z, t, t, &ys, k3)?;
                for i in 0..n {
                    yn[i] = y[i] + hs * (B[0] * k1[i] + B[1] * k2[i] + B[2] * k3[i]);
                }
                call(&mut f, &mut ctx, &mut z, b, b_shown, &yn, k4)?;
                stats.f_calls += 3;
                all_finite = [k1, &*k2, &*k3, &*k4].into_iter().all(|k| usable(k, hs)) && usable(&y, 1.0) && usable(&yn, 1.0);
                if !all_finite {
                    break;
                }
                let c = &mut ctx.cur;
                if ctx.implicit {
                    let change = (0..n).map(|i| (yn[i] - c.y1[i]).abs() + 4.0 / 27.0 * hs * (k4[i] - c.k1[i]).abs());
                    let change = w.of(change, &y, &yn);
                    // (the bound behind SETTLED needs changes that are halved; from the second sweep on that is seen)
                    settled = change <= SETTLED && 2.0 * change <= last;
                    last = change;
                } else {
                    settled = true;
                }
                c.y1.copy_from_slice(&yn);
                c.k1.copy_from_slice(k4);
                if settled {
                    break;
                }
            }
            let err = if settled {
                // (two estimates, SPEC.md, Method 5: the pair's own is 0 for y' = -L y at h = 1/L, and the first step's rule leads there)
                let pair = w.of((0..n).map(|i| hs * (EW[0] * k[0][i] + EW[1] * k[1][i] + EW[2] * k[2][i] + EW[3] * k[3][i])), &y, &yn);
                let second = w.of((0..n).map(|i| hs * (E2[0] * k[0][i] + E2[1] * k[1][i] + E2[2] * k[2][i])), &y, &yn);
                if second > pair || second.is_nan() { second } else { pair }
            } else {
                f64::INFINITY
            };
            if !(err <= 1.0) {
                if settled { stats.rejected += 1 } else { stats.failed += 1 }
                // (not hs <= least: b was rounded, so hs can be a little more than least)
                if b <= a + least {
                    status = if all_finite { Status::StepTooSmall } else { Status::NonFinite };
                    break 'run;
                }
                let r = if settled { 0.9 / err.cbrt() } else { 0.5 };
                h = hs * if r > 0.2 { r } else { 0.2 };
                retry = true;
                continue;
            }

            // Accepted. Where does it end?
            let mut stop_at = b;
            let mut stop = false;
            if let (Some(g), true) = (&mut g, ng > 0) {
                call(g, &mut ctx, &mut z, b, b_shown, &yn, &mut gb)?;
                stats.g_calls += 1;
                if gb.iter().any(|v| v.is_nan()) {
                    status = Status::NonFiniteEvent;
                    break 'run;
                }
                let mut hits: Vec<(f64, usize)> = Vec::new();
                for i in waiting.drain(..) {
                    if (direction[i] > 0) == (gb[i] > 0.0) && gb[i] != 0.0 {
                        hits.push((t0, i));
                    }
                }
                for i in 0..ng {
                    if !crosses(ga[i], gb[i], direction[i]) {
                        continue;
                    }
                    let r = locate(a, b, ga[i] < 0.0, |t| {
                        if cancelled() {
                            return Err(Error::Cancelled);
                        }
                        stats.g_calls += 1;
                        cubic(a, b, [&y, &k[0], &yn, &k[3]], t, Some(&mut ys), None);
                        call(g, &mut ctx, &mut z, t, t, &ys, &mut gx).map(|()| gx[i])
                    })?;
                    let Some(t) = r else {
                        status = Status::NonFiniteEvent;
                        break 'run;
                    };
                    hits.push((t, i));
                    // (a zero that can't be told from one at t0 doesn't end the run)
                    if terminal[i] && !same(t0, t, t0.abs().max(t.abs())) {
                        stop = true;
                        stop_at = stop_at.min(t);
                    }
                }
                hits.retain(|h| h.0 <= stop_at);
                hits.sort_by(|p, q| p.0.total_cmp(&q.0).then(p.1.cmp(&q.1)));
                if stored(&ctx.store, found.len() + hits.len(), 1) > o.max_stored {
                    status = Status::MemoryLimit;
                    break 'run;
                }
                for (t, i) in hits {
                    cubic(a, b, [&y, &k[0], &yn, &k[3]], t, Some(&mut ys), None);
                    found.push(Event { t, index: i, y: ys.clone() });
                }
                std::mem::swap(&mut ga, &mut gb);
            }
            if stored(&ctx.store, found.len(), 1) > o.max_stored {
                status = Status::MemoryLimit;
                break 'run;
            }
            ctx.store.push([a, b, stop_at], [&y, &k[0], &yn, &k[3]]);
            stats.steps += 1;
            if let Some(cb) = &mut on_step {
                if stop {
                    cubic(a, b, [&y, &k[0], &yn, &k[3]], stop_at, Some(&mut ys), None);
                }
                if !cb(stop_at, if stop { &ys } else { &yn }).map_err(Error::User)? && !stop {
                    status = Status::Stopped;
                    break 'run;
                }
            }
            if stop {
                status = Status::TerminalEvent;
                break 'run;
            }
            let grow = if err > 0.0 { (0.9 / err.cbrt()).clamp(0.2, 5.0) } else { 5.0 };
            // (our decision, SPEC.md, Method 5: a step cut short by a break says little about the length of the next one,
            // so the length planned before the cut still counts, unless the error asks for a shorter step)
            h = if retry { hs * grow.min(1.0) } else { (hs * grow).max(if grow >= 1.0 { h } else { 0.0 }) };
            retry = false;
            a = b;
            std::mem::swap(&mut y, &mut yn);
            let (k1, rest) = k.split_at_mut(1);
            std::mem::swap(&mut k1[0], &mut rest[2]);
            ctx.cur.a = a;
            ctx.cur.y.copy_from_slice(&y);
        }
        a_order = end_order;
    }
    stats.history_calls = ctx.history_calls;
    let store = ctx.store;
    if rest.is_none() {
        breaks.retain(|b| b.t <= store.end());
    }
    Ok(Solution { status, stats, events: found, breaks, store, rest })
}
