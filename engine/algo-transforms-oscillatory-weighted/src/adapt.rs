//! The adaptive part of QAWO, QAWC and QAWS. Adapted from QUADPACK's dqawoe, dqawce, dqawse and dqpsrt, from SciPy
//! 1.18.1's scipy/integrate/__quadpack.c (the same routines in C), and from src/adapt.rs of the pack quad.adaptive-gk
//! (`push`, `reorder`, `within`, `final_error`, `sums`, and the loop of `qawo` with its repaired sums).
use crate::rules::{cauchy, middle, Algebraic, Local, Oscillatory};
use crate::{Error, Integral, Options, Status};
use quad_adaptive_gk::Epsilon;

const EPS: f64 = f64::EPSILON;
/// The sum of the values is made again when the sum of the integrals of |f| has fallen by this factor.
const PEAK: f64 = 4.0;

pub(crate) fn push<T, E>(v: &mut Vec<T>, x: T) -> Result<(), Error<E>> {
    if v.len() == v.capacity() {
        v.try_reserve(1).map_err(|_| Error::Memory)?;
    }
    v.push(x);
    Ok(())
}

/// dqpsrt: `at` = iord[rank] was cut, its larger half stays at `at`, the other one is the last. Keeps iord descending
/// and returns the interval that has the given rank afterwards.
fn reorder(limit: usize, e: &[f64], iord: &mut [u32], at: usize, rank: &mut usize) -> usize {
    let last = e.len() - 1;
    let error = |i: u32| e[i as usize];
    if last < 2 {
        iord[0] = 0;
        iord[1] = 1;
        return iord[*rank] as usize;
    }
    let large = e[at];
    // upwards, if cutting made the error larger
    while *rank > 0 && large > error(iord[*rank - 1]) {
        iord[*rank] = iord[*rank - 1];
        *rank -= 1;
    }
    // only as many as can still be cut are kept in order
    let count = if last + 1 > limit / 2 + 2 { limit - last + 1 } else { last };
    let end = count - 1;
    let small = e[last];
    let i = (*rank + 1..count).find(|&i| large >= error(iord[i])).unwrap_or(count.max(*rank + 1));
    if i > *rank + 1 {
        iord.copy_within(*rank + 1..i, *rank);
    }
    if i > end {
        iord[end] = at as u32;
        iord[count] = last as u32;
    } else {
        iord[i - 1] = at as u32;
        let k = (i..count).rev().find(|&k| small < error(iord[k])).unwrap_or(i - 1);
        iord.copy_within(k + 1..count, k + 2);
        iord[k + 1] = last as u32;
    }
    iord[*rank] as usize
}

/// A run ends by its sum if the sum of the errors, both as it was updated and as it is made again, is within the
/// tolerance (up to rounding).
fn within(updated: f64, made: f64, tolerance: f64) -> bool {
    f64::max(updated, made) <= (1.0 + 1e-9) * tolerance
}

/// The error that is returned with a sum: as it was updated, like QUADPACK, unless that lost much of it.
fn final_error(updated: f64, made: f64) -> f64 {
    if updated < 0.5 * made || !updated.is_finite() {
        made
    } else {
        updated
    }
}

/// The sums of rlist and of elist.
fn sums(r: &Integral) -> (f64, f64) {
    r.rlist.iter().zip(&r.elist).fold((0.0, 0.0), |(v, e), (x, y)| (v + x, e + y))
}

/// A value that isn't finite has no error estimate and isn't a success.
pub(crate) fn settle(value: f64, abserr: &mut f64, status: &mut Status) {
    if !value.is_finite() || abserr.is_nan() || *abserr == f64::INFINITY {
        *abserr = f64::INFINITY;
        if *status == Status::Converged {
            *status = Status::Divergent;
        }
    }
}

/// The interval can't be cut into two that are longer than rounding errors.
fn short(a: f64, mid: f64, b: f64) -> bool {
    f64::max(a.abs(), b.abs()) <= (1.0 + 100.0 * EPS) * (mid.abs() + 1000.0 * f64::MIN_POSITIVE)
}

/// Replaces interval `at` by its halves; the one with the larger error stays at `at`, the other one is appended.
fn split<E>(r: &mut Integral, at: usize, mid: f64, l1: &Local, l2: &Local) -> Result<(), Error<E>> {
    let (a, b) = (r.alist[at], r.blist[at]);
    let (stay, go) = if l2.abserr > l1.abserr { ((mid, b, l2), (a, mid, l1)) } else { ((a, mid, l1), (mid, b, l2)) };
    (r.alist[at], r.blist[at], r.rlist[at], r.elist[at]) = (stay.0, stay.1, stay.2.value, stay.2.abserr);
    push(&mut r.alist, go.0)?;
    push(&mut r.blist, go.1)?;
    push(&mut r.rlist, go.2.value)?;
    push(&mut r.elist, go.2.abserr)
}

/// The number of indices that are kept in order.
fn ordered(last: usize, limit: usize) -> usize {
    if last > limit / 2 + 2 {
        limit + 1 - last
    } else {
        last
    }
}

/// Sorts the indices of the errors, the largest first (two pieces are in order as `split` made them).
fn by_error(e: &[f64], iord: &mut [u32]) {
    if e.len() > 2 {
        let key = |i: u32| if e[i as usize].is_nan() { f64::INFINITY } else { e[i as usize] };
        iord.sort_unstable_by(|i, j| key(*j).total_cmp(&key(*i)).then(i.cmp(j)));
    }
}

fn indices<E>(iord: &[u32]) -> Result<Vec<usize>, Error<E>> {
    let mut v = Vec::new();
    v.try_reserve_exact(iord.len()).map_err(|_| Error::Memory)?;
    v.extend(iord.iter().map(|i| *i as usize));
    Ok(v)
}

/// dqawoe on [a, b], a < b.
pub(crate) fn qawo<E>(f: &mut impl FnMut(f64) -> Result<f64, E>, rule: &mut Oscillatory, a: f64, b: f64, o: &Options, cancel: &dyn Fn() -> bool) -> Result<Integral, Error<E>> {
    let mut nonfinite = 0u64;
    let mut neval = 0u64;
    let omega = rule.omega();
    let mut counted = |x: f64| {
        let v = f(x)?;
        nonfinite += u64::from(!v.is_finite());
        Ok(v)
    };
    let mut apply = |u: f64, v: f64, level: u32| -> Result<Local, Error<E>> {
        if cancel() {
            return Err(Error::Cancelled);
        }
        let l = rule.apply(&mut counted, u, v, level as usize)?;
        neval += l.points;
        Ok(l)
    };
    let limit = o.limit;
    let mut r = Integral::zero();
    let l = apply(a, b, 0)?;
    let (mut result, mut abserr, resabs) = (l.value, l.abserr, l.resabs);
    push(&mut r.alist, a)?;
    push(&mut r.blist, b)?;
    push(&mut r.rlist, result)?;
    push(&mut r.elist, abserr)?;
    push(&mut r.level, 0)?;
    let mut iord: Vec<u32> = Vec::new();
    push(&mut iord, 0)?;
    // the integral of |f| over each subinterval
    let mut mags = Vec::new();
    push(&mut mags, resabs)?;
    r.ordered = 1;
    let mut errbnd = f64::max(o.epsabs, o.epsrel * result.abs());
    let mut ier = 0;
    if abserr <= 100.0 * EPS * resabs && abserr > errbnd {
        ier = 2;
    }
    if limit == 1 {
        ier = 1;
    }

    if ier == 0 && !(abserr <= errbnd) {
        let mut table = Epsilon::new();
        // extrapolation starts when the Kronrod rule takes over
        let phase = |half: f64| half * omega;
        let half = crate::rules::half_length(a, b);
        let mut extall = phase(0.5 * half) <= 2.0;
        if phase(half) <= 2.0 {
            table.push(result);
        }
        let one_sign = result.abs() >= (1.0 - 50.0 * EPS) * resabs;
        let mut at = 0;
        let mut errmax = abserr;
        let mut area = result;
        let mut errsum = abserr;
        let mut erlarg = 0.0;
        // the sum of mags, and the largest one since area was made
        let (mut size, mut peak) = (resabs, resabs);
        // how many subintervals have a value or an error that isn't finite
        let odd = |v: f64, e: f64| usize::from(!(v.is_finite() && e.is_finite()));
        let mut bad = odd(result, abserr);
        abserr = f64::MAX;
        let mut rank = 0;
        let (mut ktmin, mut extrap, mut noext) = (0, false, false);
        let (mut roundoff1, mut roundoff2, mut roundoff3, mut roundoff_table) = (0, 0, 0, false);
        let (mut ertest, mut correc) = (0.0, 0.0);
        // (half of what QUADPACK calls small, compared with half lengths, which don't overflow)
        let mut small = 0.75 * half;
        // the value is the sum of rlist
        let mut sum = false;

        while r.last() < limit {
            let last = r.last();
            let (a1, b2) = (r.alist[at], r.blist[at]);
            let mid = middle(a1, b2);
            let erlast = errmax;
            let level = r.level[at].saturating_add(1);
            let (l1, l2) = (apply(a1, mid, level)?, apply(mid, b2, level)?);
            let area12 = l1.value + l2.value;
            let error12 = l1.abserr + l2.abserr;
            let old = r.rlist[at];
            errsum = errsum + error12 - errmax;
            area = area + area12 - old;
            size = size + (l1.resabs + l2.resabs) - mags[at];
            peak = f64::max(peak, size);
            bad = bad + odd(l1.value, l1.abserr) + odd(l2.value, l2.abserr) - odd(old, errmax);
            if l1.resasc != l1.abserr && l2.resasc != l2.abserr {
                if !((old - area12).abs() > 1e-5 * area12.abs() || error12 < 0.99 * errmax) {
                    if extrap {
                        roundoff2 += 1;
                    } else {
                        roundoff1 += 1;
                    }
                }
                if last > 9 && error12 > errmax {
                    roundoff3 += 1;
                }
            }
            r.level[at] = level;
            push(&mut r.level, level)?;
            if roundoff1 + roundoff2 >= 10 || roundoff3 >= 20 {
                ier = 2;
            }
            if roundoff2 >= 5 {
                roundoff_table = true;
            }
            if last + 1 == limit {
                ier = 1;
            }
            if short(a1, mid, b2) {
                ier = 4;
            }
            // (which half stays decides where its |f| goes)
            let swapped = l2.abserr > l1.abserr;
            split(&mut r, at, mid, &l1, &l2)?;
            let (stay, go) = if swapped { (l2.resabs, l1.resabs) } else { (l1.resabs, l2.resabs) };
            mags[at] = stay;
            push(&mut mags, go)?;
            push(&mut iord, last as u32)?;
            at = reorder(limit, &r.elist, &mut iord, at, &mut rank);
            errmax = r.elist[at];
            let last = last + 1;

            if if area.is_finite() && size.is_finite() { peak > PEAK * size } else { bad == 0 } {
                // a large value was taken back
                if !(area.is_finite() && size.is_finite()) {
                    // the terms and estimates so far are no use: the extrapolation starts anew
                    table = Epsilon::new();
                    (abserr, ktmin, noext) = (f64::MAX, 0, false);
                }
                area = sums(&r).0;
                size = mags.iter().sum();
                peak = size;
            }
            errbnd = f64::max(o.epsabs, o.epsrel * area.abs());
            if !errsum.is_finite() && bad == 0 {
                errsum = sums(&r).1;
            }
            if errsum <= errbnd {
                let (v, e) = sums(&r);
                let bound = f64::max(o.epsabs, o.epsrel * v.abs());
                if !within(errsum, e, bound) {
                    (errsum, errbnd) = (e, bound);
                }
                if errsum <= errbnd {
                    sum = true;
                    break;
                }
            }
            if ier != 0 {
                break;
            }
            if last == 2 && extall {
                small *= 0.5;
                table.push(area);
                ertest = errbnd;
                erlarg = errsum;
                continue;
            }
            if noext {
                continue;
            }
            let width = |r: &Integral, i: usize| crate::rules::half_length(r.alist[i], r.blist[i]);
            if !extall {
                let w = width(&r, at);
                if w <= small {
                    small *= 0.5;
                    if phase(0.5 * w) <= 2.0 {
                        extall = true;
                        ertest = errbnd;
                        erlarg = errsum;
                    }
                }
                continue;
            }
            erlarg -= erlast;
            if crate::rules::half_length(a1, mid) > small {
                erlarg += error12;
            }
            if !erlarg.is_finite() && bad == 0 {
                // a NaN or an infinity was taken back
                erlarg = (0..last).filter(|i| width(&r, *i) > small).map(|i| r.elist[i]).sum();
            }
            if !extrap {
                // is the interval to be cut next one of the smallest?
                if width(&r, at) > small {
                    continue;
                }
                extrap = true;
                rank = 1;
            }
            if !roundoff_table && !(erlarg <= ertest) {
                // it is: first reduce the errors of the larger ones
                let count = if last > limit / 2 + 2 { limit + 3 - last } else { last };
                let mut found = false;
                while rank < count {
                    at = iord[rank] as usize;
                    errmax = r.elist[at];
                    if width(&r, at) > small {
                        found = true;
                        break;
                    }
                    rank += 1;
                }
                if found {
                    continue;
                }
            }
            let terms = table.len();
            let (reseps, abseps) = table.push(area);
            if terms >= 2 {
                ktmin += 1;
                if ktmin > 5 && abserr < 1e-3 * errsum {
                    ier = 5;
                }
                if !(abseps >= abserr) {
                    ktmin = 0;
                    abserr = abseps;
                    result = reseps;
                    correc = erlarg;
                    ertest = f64::max(o.epsabs, o.epsrel * reseps.abs());
                    if abserr <= ertest {
                        break;
                    }
                }
                if table.len() == 1 {
                    noext = true;
                }
                if ier == 5 {
                    break;
                }
            }
            at = iord[0] as usize;
            errmax = r.elist[at];
            rank = 0;
            extrap = false;
            small *= 0.5;
            erlarg = errsum;
        }

        // the extrapolated value, or the sum?
        let (v, e) = sums(&r);
        let errsum = final_error(errsum, e);
        if !sum {
            if abserr == f64::MAX {
                sum = true;
            } else {
                let mut compare = true;
                if ier != 0 || roundoff_table {
                    if roundoff_table {
                        abserr += f64::max(correc, 0.0);
                    }
                    if ier == 0 {
                        ier = 3;
                    }
                    if result != 0.0 && area != 0.0 {
                        sum = abserr / result.abs() > errsum / area.abs();
                    } else if abserr > errsum {
                        sum = true;
                    } else if area == 0.0 {
                        compare = false;
                    }
                }
                if compare && !sum && (one_sign || !(f64::max(result.abs(), area.abs()) <= resabs * 0.01)) {
                    let q = result / area;
                    if 0.01 > q || q > 100.0 || errsum >= area.abs() {
                        ier = 6;
                    }
                }
            }
        }
        if sum {
            result = v;
            abserr = errsum;
        }
        r.extrapolated = !sum;
        r.ordered = ordered(r.last(), limit);
    }
    r.iord = indices(&iord)?;
    r.value = result;
    r.abserr = abserr;
    r.neval = neval;
    r.nonfinite = nonfinite;
    // 3 is roundoff seen while extrapolating; QUADPACK gives it the code 2 as well
    r.status = match ier {
        0 => Status::Converged,
        1 => Status::Limit,
        2 | 3 => Status::Roundoff,
        4 => Status::BadIntegrand,
        5 => Status::NoConvergence,
        _ => Status::Divergent,
    };
    settle(r.value, &mut r.abserr, &mut r.status);
    Ok(r)
}

/// What differs between dqawce and dqawse after an interval was cut.
struct Bisection<'a> {
    /// where to cut an interval; None if it can't be cut
    cut: &'a dyn Fn(f64, f64) -> Option<f64>,
    /// the status for the numbers of the two signs of roundoff
    roundoff: fn(u32, u32) -> bool,
    /// the limit goes before roundoff
    limit_wins: bool,
    /// these ends' intervals don't count for roundoff
    ends: Option<(f64, f64)>,
}

/// The loop of dqawce and dqawse: from the intervals in `r` on, always the one with the largest error is cut.
fn bisect<E>(
    r: &mut Integral,
    apply: &mut impl FnMut(f64, f64) -> Result<Local, Error<E>>,
    way: Bisection,
    o: &Options,
) -> Result<(), Error<E>> {
    let limit = o.limit;
    let mut iord: Vec<u32> = Vec::new();
    for i in 0..r.last() {
        push(&mut iord, i as u32)?;
    }
    by_error(&r.elist, &mut iord);
    let (mut area, mut errsum) = sums(r);
    let (mut at, mut rank) = (iord[0] as usize, 0);
    let (mut roundoff1, mut roundoff2) = (0, 0);
    while r.last() < limit {
        let last = r.last();
        let (a1, b2, old, errmax) = (r.alist[at], r.blist[at], r.rlist[at], r.elist[at]);
        let Some(mid) = (way.cut)(a1, b2) else {
            r.status = Status::BadIntegrand;
            break;
        };
        let (l1, l2) = (apply(a1, mid)?, apply(mid, b2)?);
        let area12 = l1.value + l2.value;
        let error12 = l1.abserr + l2.abserr;
        errsum = errsum + error12 - errmax;
        area = area + area12 - old;
        let inside = way.ends.is_none_or(|(a, b)| a1 != a && b2 != b);
        if inside && l1.points == 15 && l2.points == 15 && l1.resasc != l1.abserr && l2.resasc != l2.abserr {
            if (old - area12).abs() < 1e-5 * area12.abs() && error12 >= 0.99 * errmax {
                roundoff1 += 1;
            }
            if last > 9 && error12 > errmax {
                roundoff2 += 1;
            }
        }
        split(r, at, mid, &l1, &l2)?;
        push(&mut iord, last as u32)?;
        at = reorder(limit, &r.elist, &mut iord, at, &mut rank);
        // both sums can keep the rounding errors of a value that was taken back
        if !(area.is_finite() && errsum.is_finite()) {
            (area, errsum) = sums(r);
        }
        let mut done = errsum <= f64::max(o.epsabs, o.epsrel * area.abs());
        if done {
            let (v, e) = sums(r);
            let bound = f64::max(o.epsabs, o.epsrel * v.abs());
            done = within(errsum, e, bound);
            if !done {
                (area, errsum) = (v, e);
            }
        }
        if done {
            break;
        }
        // the interval to be cut next has nothing but rounding errors
        let floor = [&l1, &l2].iter().any(|l| l.floor && l.abserr == r.elist[at]);
        let roundoff = floor || (way.roundoff)(roundoff1, roundoff2);
        if roundoff {
            r.status = Status::Roundoff;
        }
        if last + 1 == limit && (way.limit_wins || !roundoff) {
            r.status = Status::Limit;
        }
        if short(a1, mid, b2) {
            r.status = Status::BadIntegrand;
        }
        if r.status != Status::Converged {
            break;
        }
    }
    let (v, e) = sums(r);
    r.value = v;
    r.abserr = final_error(errsum, e);
    r.ordered = ordered(r.last(), limit);
    r.iord = indices(&iord)?;
    Ok(())
}

/// dqawce on [a, b], a < b, c not an end.
pub(crate) fn qawc<E>(f: &mut impl FnMut(f64) -> Result<f64, E>, a: f64, b: f64, c: f64, o: &Options, cancel: &dyn Fn() -> bool) -> Result<Integral, Error<E>> {
    let (mut nonfinite, mut neval) = (0u64, 0u64);
    let mut counted = |x: f64| {
        let v = f(x)?;
        nonfinite += u64::from(!v.is_finite());
        Ok(v)
    };
    let mut apply = |u: f64, v: f64| -> Result<Local, Error<E>> {
        if cancel() {
            return Err(Error::Cancelled);
        }
        let l = cauchy(&mut counted, u, v, c).map_err(Error::Integrand)?;
        neval += l.points;
        Ok(l)
    };
    let mut r = Integral::zero();
    let l = apply(a, b)?;
    push(&mut r.alist, a)?;
    push(&mut r.blist, b)?;
    push(&mut r.rlist, l.value)?;
    push(&mut r.elist, l.abserr)?;
    (r.value, r.abserr) = (l.value, l.abserr);
    let bound = f64::max(o.epsabs, o.epsrel * l.value.abs());
    if o.limit == 1 {
        r.status = Status::Limit;
    }
    if o.limit == 1 || l.abserr < f64::min(0.01 * l.value.abs(), bound) {
        push(&mut r.iord, 0)?;
        r.ordered = 1;
    } else {
        // never at the pole, whose place would be an end then
        let cut = |l: f64, r: f64| {
            let mid = middle(l, r);
            if !(l < c && c < r) {
                return Some(mid);
            }
            let (left, right) = (middle(l, c), middle(c, r));
            let (first, second) = if c <= mid { (right, left) } else { (left, right) };
            [first, second].into_iter().find(|m| *m != c && l < *m && *m < r)
        };
        let way = Bisection { cut: &cut, roundoff: |n1, n2| n1 >= 6 && n2 > 20, limit_wins: true, ends: None };
        bisect(&mut r, &mut apply, way, o)?;
    }
    (r.neval, r.nonfinite) = (neval, nonfinite);
    settle(r.value, &mut r.abserr, &mut r.status);
    Ok(r)
}

/// dqawse.
pub(crate) fn qaws<E>(f: &mut impl FnMut(f64) -> Result<f64, E>, rule: &Algebraic, o: &Options, cancel: &dyn Fn() -> bool) -> Result<Integral, Error<E>> {
    let (mut nonfinite, mut neval) = (0u64, 0u64);
    let mut counted = |x: f64| {
        let v = f(x)?;
        nonfinite += u64::from(!v.is_finite());
        Ok(v)
    };
    let mut apply = |u: f64, v: f64| -> Result<Local, Error<E>> {
        if cancel() {
            return Err(Error::Cancelled);
        }
        let l = rule.apply(&mut counted, u, v).map_err(Error::Integrand)?;
        neval += l.points;
        Ok(l)
    };
    let mut r = Integral::zero();
    let mid = middle(rule.a, rule.b);
    let (l1, l2) = (apply(rule.a, mid)?, apply(mid, rule.b)?);
    push(&mut r.alist, rule.a)?;
    push(&mut r.blist, rule.b)?;
    push(&mut r.rlist, 0.0)?;
    push(&mut r.elist, 0.0)?;
    split(&mut r, 0, mid, &l1, &l2)?;
    // the weight's peak: the pieces there are cut until the rules can't miss it, whatever the estimates say
    let mut hidden = false;
    while let Some(i) = (0..r.last()).find(|i| rule.hides_peak(r.alist[*i], r.blist[*i])) {
        let (l, h) = (r.alist[i], r.blist[i]);
        let mid = middle(l, h);
        hidden = r.last() >= o.limit || short(l, mid, h);
        if hidden {
            r.status = if r.last() >= o.limit { Status::Limit } else { Status::BadIntegrand };
            break;
        }
        let (l1, l2) = (apply(l, mid)?, apply(mid, h)?);
        split(&mut r, i, mid, &l1, &l2)?;
    }
    (r.value, r.abserr) = sums(&r);
    let done = r.abserr <= f64::max(o.epsabs, o.epsrel * r.value.abs());
    if o.limit == 2 {
        r.status = Status::Limit;
    }
    if done || hidden || r.last() >= o.limit {
        let mut iord: Vec<u32> = Vec::new();
        for i in 0..r.last() {
            push(&mut iord, i as u32)?;
        }
        by_error(&r.elist, &mut iord);
        r.iord = indices(&iord)?;
        r.ordered = ordered(r.last(), o.limit);
        if !done && !hidden {
            r.status = Status::Limit;
        }
    } else {
        let cut = |l: f64, r: f64| Some(middle(l, r));
        let way = Bisection { cut: &cut, roundoff: |n1, n2| n1 >= 6 || n2 >= 20, limit_wins: false, ends: Some((rule.a, rule.b)) };
        bisect(&mut r, &mut apply, way, o)?;
    }
    (r.neval, r.nonfinite) = (neval, nonfinite);
    settle(r.value, &mut r.abserr, &mut r.status);
    Ok(r)
}
