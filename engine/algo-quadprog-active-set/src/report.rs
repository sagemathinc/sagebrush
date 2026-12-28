//! From the scaled state back to the data as given: residuals, rays and Farkas vectors checked there.

use crate::dense::{absdot, axpy, dot, dot_abs, inf, norm2, poll, rows_between_polls, tmul, Cancel};
use crate::exact::{dot2, dot2_sum, ilog2, ldexp, ExactSum, Twice};
use crate::fact::Fact;
use crate::solver::{End, Item, Scaled, State};
use crate::{Convexity, Error, Farkas, Inertia, Problem, Ray, RayKind, Residuals, Side, Solution, Verdict};
use std::cmp::Ordering;

/// The original x of a state, inside its bounds.
pub fn original_x(p: &Problem, st: &State) -> Vec<f64> {
    (0..p.n).map(|j| ldexp(st.x[j], st.s.d[j]).max(p.l[j]).min(p.u[j])).collect()
}

fn row<'a>(p: &Problem<'a>, i: usize) -> &'a [f64] {
    &p.a[i * p.n..(i + 1) * p.n]
}

/// A point with multipliers, measured against the data as given.
struct Measured {
    x: Vec<f64>,
    y: Vec<f64>,
    z: Vec<f64>,
    hx: Vec<f64>,
    res: Residuals,
    /// every row holds, and every working row is active, up to the rounding errors of its own terms
    rows_ok: bool,
    /// every component of the stationarity residual is at the rounding level of its own terms, and that level is small against g
    stat_ok: bool,
}

fn measure(p: &Problem, st: &State, x: Vec<f64>, y: Vec<f64>, kkt: bool, cvx: Convexity) -> Measured {
    let (n, m) = (p.n, p.m);
    let mut hx = vec![0.0; n];
    let mut size = vec![0.0; n];
    let often = rows_between_polls(n);
    for i in 0..n {
        if i % often == 0 && (st.cancel)() {
            break;
        }
        for j in 0..n {
            // the symmetric part; halving a subnormal entry would round it
            let (a, b) = (p.h[i * n + j], p.h[j * n + i]);
            let t = if a == b { a * x[j] } else { a * (0.5 * x[j]) + b * (0.5 * x[j]) };
            hx[i] += t;
            size[i] += t.abs();
        }
    }
    let level = crate::solver::noise_level(n);
    let mut res = Residuals::default();
    let (mut rows_ok, mut stat_ok) = (true, true);
    for i in 0..m {
        if i % often == 0 && (st.cancel)() {
            break;
        }
        let v = dot(row(p, i), &x);
        if !v.is_finite() {
            res.rows = f64::INFINITY; // no verdict
        }
        let t = (p.cl[i] - v).max(v - p.cu[i]).max(0.0);
        if t > 0.0 {
            let sz = absdot(row(p, i), &x);
            res.rows = res.rows.max(t);
            res.rows_rel = res.rows_rel.max(t / sz.max(f64::MIN_POSITIVE)).min(f64::MAX);
            // only rounding is excused: 1e-9 of the terms can be more than everything the row asks for
            rows_ok &= t <= level * sz;
        }
    }
    let terms: f64 = (0..n).map(|j| x[j].abs() * (0.5 * size[j] + p.g[j].abs())).sum();
    let mut z = vec![0.0; n];
    if kkt {
        let mut r: Vec<f64> = hx.iter().zip(p.g).map(|(a, b)| a + b).collect();
        for j in 0..n {
            size[j] += p.g[j].abs();
        }
        for i in 0..m {
            if i % often == 0 && (st.cancel)() {
                break;
            }
            if y[i] != 0.0 {
                axpy(-y[i], row(p, i), &mut r);
                for (s, a) in size.iter_mut().zip(row(p, i)) {
                    *s += (a * y[i]).abs();
                }
            }
        }
        // on a variable's own bound the residual is its multiplier
        for w in &st.w {
            if let Item::Con(c, side) = w {
                if *c < n {
                    z[*c] = right_sign(r[*c], *side);
                    r[*c] -= z[*c];
                    size[*c] += z[*c].abs();
                }
            }
        }
        res.stationarity = if r.iter().all(|v| v.is_finite()) { inf(&r) } else { f64::INFINITY };
        for (a, s) in r.iter().zip(&size) {
            if *a != 0.0 {
                res.stationarity_rel = res.stationarity_rel.max(a.abs() / s);
            }
        }
        // the working constraints have to be active, not only satisfied
        for w in &st.w {
            if let Item::Con(c, side) = w {
                if *c >= n {
                    let b = if *side == Side::Upper { p.cu[c - n] } else { p.cl[c - n] };
                    let (v, sz) = dot_abs(row(p, c - n), &x);
                    rows_ok &= (v - b).abs() <= level * sz;
                } else {
                    rows_ok &= x[*c] == if *side == Side::Upper { p.u[*c] } else { p.l[*c] };
                }
            }
        }
        // each component against its own terms, and only rounding is excused (NaN fails too)
        stat_ok &= res.stationarity_rel <= level;
        // so far out that rounding hides g itself, nothing is known about the slope: only a definite H needs none
        let big = p.g.iter().zip(&st.s.d).map(|(g, &d)| ldexp(g.abs(), d)).fold(0.0, f64::max);
        if big > 0.0 && cvx != Convexity::Definite {
            for j in 0..n {
                let t = r[j].abs().max(if z[j] == 0.0 { 2.0 * f64::EPSILON * size[j] } else { 0.0 });
                stat_ok &= ldexp(t, st.s.d[j]) <= 1e-3 * big;
            }
        }
    }
    rows_ok = rows_ok && tied(p, st, &x, &y, terms);
    Measured { x, y, z, hx, res, rows_ok, stat_ok }
}

/// The rows were measured against the rounding of their own terms. Where x is far larger than the data that hides what they ask for, and x can be
/// far from every feasible point. So either each row (each side of it that is violated or in the working set) is missed by no more than the rounding
/// level of its own bound (if that is 0, of the data); or the misses can be repaired: the working normals are clearly independent, the short step onto them is less than any
/// other constraint has left, and it changes f by less than 1e-9 of its terms (y times the misses). In scaled numbers, the misses in twice the working precision.
fn tied(p: &Problem, st: &State, x: &[f64], y: &[f64], terms: f64) -> bool {
    let n = p.n;
    let data = st.data_size();
    let level = crate::solver::noise_level(n);
    let mut working = vec![None; n + p.m];
    for w in &st.w {
        if let Item::Con(c, side) = w {
            working[*c] = Some(*side);
        }
    }
    // how far row i is inside its bounds, or (working) from the one it is held at; and what counts as nothing there
    let often = rows_between_polls(8 * n);
    let left = |i: usize| {
        if i % often == 0 && (st.cancel)() {
            return (0.0, 0.0);
        }
        let to = |b: f64| if b.is_finite() { ldexp(dot2(-b, row(p, i), x), st.s.e[i]) } else { -b };
        let (t, b) = match working[n + i] {
            Some(Side::Upper) => (-to(p.cu[i]).abs(), p.cu[i]),
            Some(_) => (-to(p.cl[i]).abs(), p.cl[i]),
            None if to(p.cl[i]) < -to(p.cu[i]) => (to(p.cl[i]), p.cl[i]),
            None => (-to(p.cu[i]), p.cu[i]),
        };
        (t, level * if b == 0.0 { data } else { ldexp(b.abs(), st.s.e[i]) })
    };
    let left: Vec<(f64, f64)> = (0..p.m).map(left).collect();
    if data == 0.0 || left.iter().all(|t| t.0 >= -t.1) {
        return true;
    }
    let miss = (0..p.m).filter(|&i| working[n + i].is_some()).fold(0.0, |m, i| left[i].0.min(m));
    let least = st.independence();
    let step = -2.0 * (st.f.l.len() as f64).sqrt() * miss / least;
    let room = |j: usize| ldexp((x[j] - p.l[j]).min(p.u[j] - x[j]), -st.s.d[j]);
    let change: f64 = (0..p.m).map(|i| y[i].abs() * ldexp(left[i].0.min(0.0).abs(), -st.s.e[i])).sum();
    least > 1e-4
        && change <= 1e-9 * terms
        && (0..n).all(|j| working[j].is_some() || room(j) > step)
        && (0..p.m).all(|i| working[n + i].is_some() || left[i].0 > step * norm2(&st.s.a[i * n..(i + 1) * n]))
}

/// x and the multipliers of a state, measured. Where the exact value is 0, a rounding error is as large as the terms it is measured
/// against; so if the test fails, entries at the rounding level of the largest ones are set to 0, and the result has to pass the same test.
fn judge(p: &Problem, st: &State, mu: Option<&[f64]>, cvx: Convexity) -> Measured {
    let (n, m) = (p.n, p.m);
    let kkt = mu.is_some();
    let rows = |cut: f64| -> Vec<f64> {
        let mut y = vec![0.0; m];
        for (w, &v) in st.w.iter().zip(mu.unwrap_or(&[])) {
            if let Item::Con(c, side) = w {
                if *c >= n && v.abs() > cut {
                    y[c - n] = right_sign(ldexp(v, st.s.e[c - n]), *side);
                }
            }
        }
        y
    };
    let x = original_x(p, st);
    let first = measure(p, st, x.clone(), rows(0.0), kkt, cvx);
    if first.rows_ok && first.stat_ok {
        return first;
    }
    let noise = crate::solver::noise_level(n);
    let cut = noise * st.way().max(st.length());
    // a variable of the working set stays on its bound, however small that is
    let mut held = vec![false; n];
    for w in &st.w {
        if let Item::Con(c, _) = w {
            if *c < n {
                held[*c] = true;
            }
        }
    }
    let x0: Vec<f64> = (0..n).map(|j| if !held[j] && st.x[j].abs() <= cut && p.l[j] <= 0.0 && p.u[j] >= 0.0 { 0.0 } else { x[j] }).collect();
    let ycut = noise * st.way_grad();
    for (x, cut) in [(&x0, 0.0), (&x, ycut), (&x0, ycut)] {
        let t = measure(p, st, x.clone(), rows(cut), kkt, cvx);
        if t.rows_ok && t.stat_ok {
            return t;
        }
    }
    first
}

/// x and the multipliers of the working set as they will be returned, in the scaled units.
pub fn returned(p: &Problem, st: &State, mu: &[f64], cvx: Convexity) -> (Vec<f64>, Vec<f64>) {
    let t = judge(p, st, Some(mu), cvx);
    let last = |w: &Item| match w {
        Item::Con(c, _) if *c < p.n => ldexp(t.z[*c], st.s.d[*c]),
        Item::Con(c, _) => ldexp(t.y[c - p.n], -st.s.e[c - p.n]),
        Item::Temp(..) => 0.0,
    };
    (t.x.iter().zip(&st.s.d).map(|(x, d)| ldexp(*x, -d)).collect(), st.w.iter().map(last).collect())
}

/// Do the rows, and (with multipliers) the stationarity of the point found pass the end test?
pub fn accepted(p: &Problem, st: &State, mu: Option<&[f64]>, cvx: Convexity) -> (bool, bool) {
    let t = judge(p, st, mu, cvx);
    // a variable that was moved back to its bound by more than rounding is a missed constraint, also if only the gradient shows it
    let near = |j: usize| {
        let v = ldexp(st.x[j], st.s.d[j]);
        let level = crate::solver::noise_level(p.n) * v.abs();
        v >= p.l[j] - level && v <= p.u[j] + level
    };
    (t.rows_ok && (t.stat_ok || (0..p.n).all(near)), t.stat_ok)
}

pub fn finish(p: &Problem, st: &State, end: End, cvx: Convexity, cancel: Cancel) -> Result<Solution, Error> {
    let (mut inertia, mut strict) = (Inertia::default(), false);
    let mut mu = None;
    if let End::Kkt { inertia: it, strict: s, mu: v } = &end {
        (inertia, strict, mu) = (*it, *s, Some(&v[..]));
    }
    let value = |t: &Measured| t.x.iter().zip(&t.hx).zip(p.g).map(|((x, h), g)| x * (0.5 * h + g)).sum::<f64>();
    let finite = |t: &Measured| {
        let r = [value(t), t.res.rows, t.res.rows_rel, t.res.stationarity, t.res.stationarity_rel];
        t.x.iter().chain(&t.y).chain(&t.z).chain(&r).all(|v| v.is_finite())
    };
    let point = judge(p, st, mu, cvx);
    let finite = finite(&point);
    // where the products of the better sum leave the range of doubles, the plain one is returned
    let objective = Some(objective(p, &point.x, cancel)).filter(|v| v.is_finite()).unwrap_or_else(|| value(&point));
    let Measured { x, y, z, res, rows_ok, stat_ok, .. } = point;
    let ok = rows_ok && stat_ok;
    let verdict = match end {
        // no verdict comes with a number that is not finite (but for the radius of a Farkas vector)
        _ if !finite => Verdict::Unresolved,
        End::Kkt { .. } if !ok || st.rough => Verdict::Unresolved,
        End::Kkt { .. } => match cvx {
            Convexity::Definite | Convexity::Semidefinite => Verdict::Global,
            Convexity::WithinRounding(_) => Verdict::NearGlobal,
            Convexity::NotConvex if strict => Verdict::StrictLocal,
            Convexity::NotConvex => Verdict::KktPoint,
        },
        End::Ray(d) => match ray(p, st, &x, &d, cancel)? {
            Some(r) if ok => Verdict::Unbounded(r),
            _ => Verdict::Unresolved,
        },
        End::Infeasible(f) => Verdict::Infeasible(f),
        End::Limit(feasible) => Verdict::IterationLimit { feasible: feasible && ok },
        End::Lost => Verdict::Unresolved,
    };
    let working_set = st
        .w
        .iter()
        .filter_map(|w| match w {
            Item::Con(c, side) => Some((*c, *side)),
            Item::Temp(..) => None,
        })
        .collect();
    if !crate::solver::is_kkt(&verdict) {
        (inertia, strict) = (Inertia::default(), false);
    }
    Ok(Solution { verdict, x, y, z, objective, working_set, inertia, convexity: cvx, strict, iterations: st.iter, residuals: res })
}

/// f(x) in twice the working precision. x'Hx is that of the symmetric part of H, whatever H is.
fn objective(p: &Problem, x: &[f64], cancel: Cancel) -> f64 {
    let mut f = Twice::new(0.0);
    let often = rows_between_polls(8 * p.n);
    for (i, &v) in x.iter().enumerate() {
        if i % often == 0 && cancel() {
            break;
        }
        let (s, rest) = dot2_sum(0.0, &p.h[i * p.n..(i + 1) * p.n], x).parts();
        f.add_prod(0.5 * v, s);
        f.add_prod(0.5 * v, rest);
        f.add_prod(p.g[i], v);
    }
    f.value()
}

fn right_sign(v: f64, side: Side) -> f64 {
    match side {
        Side::Lower => v.max(0.0),
        Side::Upper => v.min(0.0),
        Side::Equal => v,
    }
}

/// So many entries are looked at between two questions to the cancel callback.
const POLL: usize = 4096;

/// v as integers over a common denominator <= 64, if it is that within 1e-8 of its largest entry.
fn integral(v: &[f64]) -> Option<Vec<f64>> {
    let big = inf(v);
    if !(big > 0.0 && big.is_finite()) {
        return None;
    }
    for q in 1..=64 {
        let t = f64::from(q) / big;
        if v.iter().all(|a| (a * t - (a * t).round()).abs() <= 1e-8 * f64::from(q)) {
            return Some(v.iter().map(|a| (a * t).round() + 0.0).collect());
        }
    }
    None
}

/// The same where every entry has its own unit: v as short integers times powers of two over a common denominator <= 10000.
fn short(v: &[f64], cancel: Cancel) -> Result<Option<Vec<f64>>, Error> {
    let big = inf(v);
    let round = |a: f64| if a == 0.0 { 0.0 } else { ldexp(ldexp(a, 16 - ilog2(a)).round(), ilog2(a) - 16) };
    for q in 1..=10_000 {
        let t = f64::from(q) / big;
        let mut all = true;
        for part in v.chunks(POLL) {
            poll(cancel)?;
            all = part.iter().all(|a| (a * t - round(a * t)).abs() <= 1e-9 * (a * t).abs());
            if !all {
                break;
            }
        }
        if all {
            return Ok(Some(v.iter().map(|a| round(a * t)).collect()));
        }
    }
    Ok(None)
}

/// The ray in the original variables, if its inequalities hold: exactly (tried on a nearby integer vector too), or up to rounding.
pub fn ray(p: &Problem, st: &State, x: &[f64], ds: &[f64], cancel: Cancel) -> Result<Option<Ray>, Error> {
    let big = inf(ds);
    if !(big > 0.0 && big.is_finite()) {
        return Ok(None);
    }
    // the direction with its rounding errors set to 0 (they would run into bounds), as integers if it is that, and as it is
    let cleaned = |cut: f64| -> Vec<f64> {
        (0..p.n)
            .map(|j| {
                let t = ds[j] / big;
                let into = if t < 0.0 { p.l[j].is_finite() } else { p.u[j].is_finite() };
                ldexp(if t.abs() <= cut || (into && t.abs() <= 1e-9) { 0.0 } else { t }, st.s.d[j])
            })
            .collect()
    };
    let (clean, raw) = (cleaned(1e-12), cleaned(0.0));
    if clean.iter().chain(&raw).any(|v| !v.is_finite()) || inf(&clean) == 0.0 {
        return Ok(None);
    }
    let whole = integral(&clean);
    let candidates = [whole.as_ref(), Some(&clean), Some(&raw)];
    let bounds_ok = |d: &[f64]| (0..p.n).all(|j| (d[j] >= 0.0 || p.l[j] == f64::NEG_INFINITY) && (d[j] <= 0.0 || p.u[j] == f64::INFINITY));
    for d in candidates.into_iter().flatten().filter(|d| bounds_ok(d)) {
        if let Some(kind) = exact_ray(p, x, d, cancel)? {
            return Ok(Some(Ray { d: d.clone(), kind, exact: true }));
        }
    }
    for d in candidates.into_iter().flatten().filter(|d| bounds_ok(d)) {
        if let Some(kind) = rounded_ray(p, &st.s, x, d, st.cvx, cancel) {
            return Ok(Some(Ray { d: d.clone(), kind, exact: false }));
        }
    }
    Ok(None)
}

/// The ray's inequalities up to rounding. A definite H has no ray, whatever rounding says. For the others a small d'Hd > 0 is taken for
/// zero here; whether it is one was asked more sharply before (`soft`), so that this line was followed at all.
fn rounded_ray(p: &Problem, s: &Scaled, x: &[f64], d: &[f64], cvx: Convexity, cancel: Cancel) -> Option<RayKind> {
    if cvx == Convexity::Definite {
        return None;
    }
    let size = (0..p.n).map(|j| ldexp(d[j].abs(), -s.d[j])).fold(0.0, f64::max);
    let often = rows_between_polls(2 * p.n);
    for i in 0..p.m {
        if i % often == 0 && cancel() {
            return None;
        }
        let v = dot(row(p, i), d);
        let t = crate::solver::noise_level(p.n) * absdot(row(p, i), d) + ldexp(crate::solver::noise_level(p.n) * size, -s.e[i]);
        if (v < -t && p.cl[i].is_finite()) || (v > t && p.cu[i].is_finite()) {
            return None;
        }
    }
    let (mut q, mut qs, mut sl, mut ss) = (0.0, 0.0, 0.0, 0.0);
    for i in 0..p.n {
        let r = &p.h[i * p.n..(i + 1) * p.n];
        let (hd, hda) = (dot(r, d), absdot(r, d));
        q += d[i] * hd;
        qs += d[i].abs() * hda;
        sl += p.g[i] * d[i] + x[i] * hd;
        ss += (p.g[i] * d[i]).abs() + x[i].abs() * hda;
    }
    let e = crate::solver::noise_level(p.n);
    if q < -e * qs {
        Some(RayKind::NegativeCurvature)
    } else if q <= e * qs && sl < -e * ss {
        Some(RayKind::Linear)
    } else {
        None
    }
}

fn exact_ray(p: &Problem, x: &[f64], d: &[f64], cancel: Cancel) -> Result<Option<RayKind>, Error> {
    let n = p.n;
    for i in 0..p.m {
        let mut s = ExactSum::new();
        for (a, b) in row(p, i).iter().zip(d) {
            s.add_prod(*a, *b);
        }
        match s.sign() {
            Some(Ordering::Equal) => {}
            Some(Ordering::Less) if p.cl[i] == f64::NEG_INFINITY => {}
            Some(Ordering::Greater) if p.cu[i] == f64::INFINITY => {}
            _ => return Ok(None),
        }
        if i % 256 == 0 {
            poll(cancel)?;
        }
    }
    let (mut q, mut sl) = (ExactSum::new(), ExactSum::new());
    for i in 0..n {
        poll(cancel)?;
        for j in 0..n {
            let h = p.h[i * n + j];
            if h != 0.0 && d[j] != 0.0 {
                q.add_prod3(h, d[i], d[j]);
                // twice (Hx + g)'d, with the symmetric part of H: nothing is halved, so nothing rounds
                sl.add_prod3(h, x[i], d[j]);
            }
            if h != 0.0 && d[i] != 0.0 {
                sl.add_prod3(h, d[i], x[j]);
            }
        }
        sl.add_prod(p.g[i], 2.0 * d[i]);
    }
    Ok(match (q.sign(), sl.sign()) {
        (Some(Ordering::Less), _) => Some(RayKind::NegativeCurvature),
        (Some(Ordering::Equal), Some(Ordering::Less)) => Some(RayKind::Linear),
        _ => None,
    })
}

/// The certificate in the original variables, with z recomputed to cancel A'y and every residual bounded; only if it proves that there is
/// no feasible point at all.
pub fn farkas(p: &Problem, st: &State, lam: &[f64], cancel: Cancel) -> Result<Option<Farkas>, Error> {
    let (n, m) = (p.n, p.m);
    // for the short form, rounding errors of the size they have in the scaled numbers are 0
    let cut = 1e-12 * inf(&lam[n..]);
    let form = |cut: f64| -> Vec<f64> { (0..m).map(|i| if lam[n + i].abs() <= cut { 0.0 } else { ldexp(lam[n + i], st.s.e[i]) }).collect() };
    let y = form(0.0);
    let mut found: Vec<Farkas> = Vec::new();
    for y in [integral(&y), short(&form(cut), cancel)?, Some(y)].into_iter().flatten() {
        found.extend(farkas_with(p, st, y, cancel)?);
    }
    found.sort_by(|a, b| b.radius.total_cmp(&a.radius));
    for f in found {
        if f.radius == f64::INFINITY || closes(p, st, &f, 1e-6, cancel)? || closes(p, st, &f, 0.0, cancel)? {
            return Ok(Some(f));
        }
    }
    Ok(None)
}

/// Are there exact multipliers near the rounded ones of `f`, with A'y + z = 0 and a positive value? Then no point is feasible, however far
/// out: SPEC.md (P4). In the scaled numbers, which are exact here. A multiplier z_j below `cut` of its terms is made 0 where it could not change its
/// sign: each choice of `cut` finds proofs that the other one misses.
fn closes(p: &Problem, st: &State, f: &Farkas, cut: f64, cancel: Cancel) -> Result<bool, Error> {
    let (n, a, lo, hi) = (p.n, &st.s.a, &st.s.lo, &st.s.hi);
    let used: Vec<usize> = (0..p.m).filter(|&i| f.y[i] != 0.0).collect();
    let y: Vec<f64> = used.iter().map(|&i| ldexp(f.y[i], -st.s.e[i])).collect();
    // s = A'y, and the columns that have to be cancelled by a change of y, as no bound takes up what is left there
    let (mut s, mut open) = (vec![0.0; n], Vec::new());
    for j in 0..n {
        poll(cancel)?;
        let (mut t, mut terms) = (ExactSum::new(), 0.0);
        for (&i, &v) in used.iter().zip(&y) {
            if ldexp(a[i * n + j], -st.s.e[i] - st.s.d[j]) != p.a[i * n + j] || ldexp(v, st.s.e[i]) != f.y[i] {
                return Ok(false);
            }
            t.add_prod(a[i * n + j], v);
            terms += (a[i * n + j] * v).abs();
        }
        let Some(v) = t.nearest() else { return Ok(false) };
        s[j] = v;
        let end = if v < 0.0 { lo[j] } else { hi[j] };
        if terms > 0.0 && (lo[j].is_infinite() || hi[j].is_infinite()) && (end.is_infinite() || v.abs() <= cut * terms) {
            open.push(j);
        }
    }
    // some rows may change, those of the working set first: M dy = -s on the open columns, B an approximate right inverse of M
    let mut free: Vec<usize> = (0..used.len()).collect();
    free.sort_by_key(|&t| !st.w.iter().any(|w| matches!(w, Item::Con(c, _) if *c == n + used[t])));
    free.truncate(2 * open.len());
    let (k, q) = (free.len(), open.len());
    let mt: Vec<f64> = open.iter().flat_map(|&j| free.iter().map(move |&t| (t, j))).map(|(t, j)| a[used[t] * n + j]).collect();
    let mut fact = Fact::without_r(k);
    for row in mt.chunks_exact(k.max(1)) {
        poll(cancel)?;
        let r = fact.qt(row);
        if fact.nz == 0 || !(norm2(&r[..fact.nz]) > 1e-9 * norm2(&r)) {
            return Ok(false);
        }
        fact.add_row(&r);
    }
    if fact.l.len() != q {
        return Ok(false);
    }
    let mut b = Vec::with_capacity(k * q);
    for t in 0..q {
        poll(cancel)?;
        let mut e = vec![0.0; q];
        e[t] = 1.0;
        fact.l_solve(&mut e);
        b.extend(fact.y_times(&e));
    }
    let rows: Vec<f64> = (0..k).map(|i| (0..q).map(|t| b[i + t * k].abs()).sum()).collect();
    if !right_inverse(&mt, &b, &rows, k, q, cancel) {
        return Ok(false);
    }
    let most = open.iter().map(|&j| s[j].abs()).fold(0.0, f64::max);
    let dy: Vec<f64> = rows.iter().map(|r| 2.01 * most * r).collect();
    // what the change costs: at the rows, and at the bounds of the other columns
    let mut loss = 0.0;
    // a bound that scaling may have rounded proves nothing
    let size = |v: f64| if v != 0.0 && v.abs() < 1e-290 { f64::INFINITY } else { v.abs() };
    for (&t, &d) in free.iter().zip(&dy) {
        let c = n + used[t];
        if lo[c] != hi[c] && !(d < y[t].abs()) {
            return Ok(false);
        }
        loss += d * size(if y[t] > 0.0 { lo[c] } else { hi[c] });
    }
    for j in (0..n).filter(|j| open.binary_search(j).is_err()) {
        let c = 1.01 * free.iter().zip(&dy).map(|(&t, d)| a[used[t] * n + j].abs() * d).sum::<f64>();
        let (all, end) = (c + 8.0 * f64::EPSILON * s[j].abs(), if s[j] < 0.0 { lo[j] } else { hi[j] });
        if all == 0.0 {
            continue;
        }
        loss += if end.is_finite() && c < s[j].abs() { all * size(end) } else { 2.0 * all * size(lo[j]).max(size(hi[j])) };
    }
    Ok(1.01 * loss + 1e-300 < f.margin)
}

/// |I - M B| < 1/2 in the largest row sum, rounding included; then |dy| <= 2 |B| max |s|. M is q x k (`mt`, row-major), B k x q (column-major),
/// `rows` the row sums of |B|.
fn right_inverse(mt: &[f64], b: &[f64], rows: &[f64], k: usize, q: usize, cancel: Cancel) -> bool {
    let mb = tmul(mt, b, k, q, q, cancel);
    let round = 4.0 * (k + q + 4) as f64 * f64::EPSILON;
    (0..q).all(|t| {
        let off: f64 = (0..q).map(|c| (mb[t + c * q] - f64::from(u8::from(t == c))).abs()).sum();
        off + round * (1.0 + absdot(&mt[t * k..(t + 1) * k], rows)) < 0.49
    })
}

fn farkas_with(p: &Problem, st: &State, y: Vec<f64>, cancel: Cancel) -> Result<Option<Farkas>, Error> {
    let (n, m) = (p.n, p.m);
    if y.iter().any(|v| !v.is_finite()) {
        return Ok(None);
    }
    let mut z = vec![0.0; n];
    let mut value = ExactSum::new();
    let mut use_bound = |v: f64, lo: f64, hi: f64| {
        let b = if v > 0.0 { lo } else { hi };
        if v != 0.0 {
            value.add_prod(v, b);
        }
        b.is_finite() || v == 0.0
    };
    for i in 0..m {
        if !use_bound(y[i], p.cl[i], p.cu[i]) {
            return Ok(None);
        }
    }
    let used: Vec<usize> = (0..m).filter(|&i| y[i] != 0.0).collect();
    let (mut inside, mut inside_size, mut outside) = (0.0, 0.0, 0.0);
    for j in 0..n {
        let mut s = ExactSum::new();
        for part in used.chunks(POLL) {
            poll(cancel)?;
            for &i in part {
                s.add_prod(p.a[i * n + j], y[i]);
            }
        }
        let Some(t) = s.nearest() else { return Ok(None) };
        let b = if t < 0.0 { p.l[j] } else { p.u[j] };
        if t != 0.0 && b.is_finite() {
            z[j] = -t;
            use_bound(-t, p.l[j], p.u[j]);
            s.add(-t);
        }
        // what is left, r x_j, is at most max(r l_j, r u_j)
        let Some(r) = s.nearest() else { return Ok(None) };
        if r != 0.0 {
            let end = if r > 0.0 { p.u[j] } else { p.l[j] };
            if end.is_finite() {
                // an overflow here ends as margin = -inf: no certificate
                inside += r * end;
                inside_size += (r * end).abs();
            } else {
                // never 0, also if the scaled number underflows
                outside += ldexp(r.abs() * (1.0 + 1e-14), st.s.d[j]) + f64::MIN_POSITIVE;
            }
        }
    }
    let slack = 4.0 * (n + m + 4) as f64 * f64::EPSILON;
    let Some(v) = value.nearest() else { return Ok(None) };
    let margin = v - slack * v.abs() - inside - slack * inside_size - 1e-300;
    if !(margin > 0.0 && margin.is_finite()) {
        return Ok(None);
    }
    // inf is a claim of its own (no feasible point at all), so an overflow of the quotient must not produce it
    let radius = if outside == 0.0 { f64::INFINITY } else { (margin / outside * (1.0 - slack)).min(f64::MAX) };
    let unit: Vec<f64> = st.s.d.iter().map(|&d| ldexp(1.0, d)).collect();
    if unit.iter().any(|v| !v.is_normal()) {
        return Ok(None);
    }
    Ok(Some(Farkas { y, z, margin, radius, unit }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_exact_slope_halves_nothing() {
        // (Hx + g)'d = 1e290 * 5e-324 - 1e-34 > 0; with the half of x1, which is 0, it looked negative
        let (h, g) = ([0.0, 1e290, 1e290, 0.0], [0.0, -1e-34]);
        let inf2 = [f64::INFINITY; 2];
        let p = Problem { n: 2, m: 0, h: &h, g: &g, a: &[], cl: &[], cu: &[], l: &[f64::NEG_INFINITY; 2], u: &inf2, x0: None };
        assert_eq!(exact_ray(&p, &[5e-324, 0.0], &[0.0, 1.0], &|| false), Ok(None));
        assert_eq!(exact_ray(&p, &[0.0, 0.0], &[0.0, 1.0], &|| false), Ok(Some(RayKind::Linear)));
        // slope 1.5 - 2 < 0 at x = (1.5, 0), and 3.5 - 2 > 0 at (3.5, 0)
        let p = Problem { h: &[0.0, 1.0, 1.0, 0.0], g: &[0.0, -2.0], ..p };
        assert_eq!(exact_ray(&p, &[1.5, 0.0], &[0.0, 1.0], &|| false), Ok(Some(RayKind::Linear)));
        assert_eq!(exact_ray(&p, &[3.5, 0.0], &[0.0, 1.0], &|| false), Ok(None));
    }

    #[test]
    fn a_definite_h_has_no_rounded_ray() {
        // by hand: d'Hd = 2^-50 for d = (1, -1) beside terms of 4, and g'd = -2: a ray up to rounding, unless H is known to be definite
        let (inf2, low2) = ([f64::INFINITY; 2], [f64::NEG_INFINITY; 2]);
        let p = Problem { n: 2, m: 0, h: &[1.0, 1.0, 1.0, 1.0 + 4.0 * f64::EPSILON], g: &[-1.0, 1.0], a: &[], cl: &[], cu: &[], l: &low2, u: &inf2, x0: None };
        let s = Scaled { n: 2, m: 0, h: p.h.to_vec(), g: p.g.to_vec(), a: vec![], lo: low2.to_vec(), hi: inf2.to_vec(), d: vec![0; 2], e: vec![] };
        let ray = |cvx| rounded_ray(&p, &s, &[0.0; 2], &[1.0, -1.0], cvx, &|| false);
        assert_eq!((ray(Convexity::WithinRounding(1e-15)), ray(Convexity::Definite)), (Some(RayKind::Linear), None));
    }

    #[test]
    fn an_inverse_that_is_none_proves_nothing() {
        // by hand: M = (1 2; 0 1), its inverse (1 -2; 0 1), columns first; and that with entries off by t: |I - M B| = 3 t in the first row
        let m = [1.0, 2.0, 0.0, 1.0];
        let good = |t: f64| right_inverse(&m, &[1.0 + t, t, -2.0, 1.0], &[3.0 + t, 1.0 + t], 2, 2, &|| false);
        assert_eq!([0.0, 0.125, 0.25, 1.0].map(good), [true, true, false, false]);
        // one row and column more than there is: 1 x 2, B = (1/2, 1/2)'
        assert!(right_inverse(&[1.0, 1.0], &[0.5, 0.5], &[0.5, 0.5], 2, 1, &|| false));
    }

    #[test]
    fn the_objective_in_twice_the_precision() {
        // by hand: ((1 + e) - 1)^2 / 2 with e = 2^-30 times 2^60, for H = v v', v = (1, -1); and an H that is symmetric up to its last bits
        let x = [2f64.powi(30) + 1.0, 2f64.powi(30)];
        let free = [f64::INFINITY; 2];
        let p = Problem { n: 2, m: 0, h: &[1.0, -1.0, -1.0, 1.0], g: &[0.25, -0.25], a: &[], cl: &[], cu: &[], l: &free, u: &free, x0: None };
        assert_eq!(objective(&p, &x, &|| false), 0.75);
        let e = f64::EPSILON;
        // 1/2 (h12 + h21) x1 x2 = -(1 + e/2) x1 x2, so 1/2 - e/2 (2^60 + 2^30) + 1/4
        let p = Problem { h: &[1.0, -1.0, -1.0 - e, 1.0], ..p };
        assert_eq!(objective(&p, &x, &|| false), 0.75 - 0.5 * e * x[0] * x[1]);
        // (x1 + x2)^2 / 2 - 2^59 x1 at (2^60, 1) is 2^60 + 1/2: the 1 in x1 + x2 is in the rest of that sum
        let p = Problem { h: &[1.0; 4], g: &[-2f64.powi(59), 0.0], ..p };
        assert_eq!(objective(&p, &[2f64.powi(60), 1.0], &|| false), 2f64.powi(60));
    }
}
