//! The adaptive part of QAGS, QAGI and QAGP. Adapted from QUADPACK's dqagse, dqagie, dqagpe and dqpsrt and from
//! SciPy 1.18.1's scipy/integrate/__quadpack.c (the same routines in C).
use crate::rule::{gk15i, gk21, half_length, middle, Local};
use crate::{Epsilon, Error, Integral, Options, Range, Status};

const EPS: f64 = f64::EPSILON;
/// The sum of the values is made again when the sum of the integrals of |f| has fallen by this factor.
const PEAK: f64 = 4.0;

fn push<T, E>(v: &mut Vec<T>, x: T) -> Result<(), Error<E>> {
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

/// A run ends by its sum if the sum of the errors, both as it was updated and as it is made again, is within the tolerance
/// (up to rounding).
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

/// `range`: the infinite one, whose variable t is then used for all intervals; `ends`: the ends of the first pieces, ascending (or the two ends of the interval); `levels`: QAGP's variant.
pub(crate) fn run<E, F: FnMut(&[f64], &mut [f64]) -> Result<(), E>>(
    f: &mut F,
    range: Option<Range>,
    ends: &[f64],
    levels: bool,
    o: &Options,
    cancel: &dyn Fn() -> bool,
) -> Result<Integral, Error<E>> {
    let mut nonfinite = 0u64;
    let mut counted = |x: &[f64], y: &mut [f64]| {
        f(x, y)?;
        nonfinite += y.iter().filter(|v| !v.is_finite()).count() as u64;
        Ok(())
    };
    let mut apply = |u: f64, v: f64| -> Result<Local, Error<E>> {
        if cancel() {
            return Err(Error::Cancelled);
        }
        match range {
            None => gk21(&mut counted, u, v),
            Some(g) => gk15i(&mut counted, g, u, v),
        }
        .map_err(Error::Integrand)
    };
    let points = match range {
        None => 21,
        Some(Range::Line) => 30,
        Some(_) => 15,
    };
    let limit = o.limit;
    let first = ends.len() - 1;
    let mut r = Integral::zero();
    let mut iord: Vec<u32> = Vec::new();

    // the first pieces
    let (mut result, mut abserr, mut resabs, mut resasc) = (0.0, 0.0, 0.0, 0.0);
    let mut ndin = Vec::new();
    // the integral of |f| over each subinterval
    let mut mags = Vec::new();
    for (i, w) in ends.windows(2).enumerate() {
        let l = apply(w[0], w[1])?;
        if levels {
            result += l.value;
            abserr += l.abserr;
            resabs += l.resabs;
            push(&mut ndin, l.abserr == l.resasc && l.abserr != 0.0)?;
            push(&mut r.level, 0)?;
        } else {
            (result, abserr, resabs, resasc) = (l.value, l.abserr, l.resabs, l.resasc);
        }
        push(&mut r.alist, w[0])?;
        push(&mut r.blist, w[1])?;
        push(&mut r.rlist, l.value)?;
        push(&mut r.elist, l.abserr)?;
        push(&mut mags, l.resabs)?;
        push(&mut iord, i as u32)?;
    }
    r.ordered = first;
    let mut errsum = abserr;
    if levels {
        errsum = 0.0;
        for (e, d) in r.elist.iter_mut().zip(&ndin) {
            if *d {
                *e = abserr;
            }
            errsum += *e;
        }
        for i in 0..first - 1 {
            if cancel() {
                return Err(Error::Cancelled);
            }
            let mut k = i;
            for j in i + 1..first {
                if !(r.elist[iord[k] as usize] > r.elist[iord[j] as usize]) {
                    k = j;
                }
            }
            iord.swap(i, k);
        }
    }
    let mut errbnd = f64::max(o.epsabs, o.epsrel * result.abs());
    let mut ier = 0;
    if abserr <= 100.0 * EPS * resabs && abserr > errbnd {
        ier = 2;
    }
    let small_enough = abserr <= errbnd;
    // QUADPACK's dqagpe has no code for limit = 1 without points: it adds up an rlist[1] that doesn't exist
    if limit == first && !(levels && first == 1 && small_enough) {
        ier = 1;
    }
    let done = small_enough && (levels || abserr != resasc) || !levels && abserr == 0.0;

    if ier == 0 && !done {
        let mut table = Epsilon::new();
        table.append(result);
        let one_sign = result.abs() >= (1.0 - 50.0 * EPS) * resabs;
        let mut at = iord[0] as usize;
        let mut errmax = r.elist[at];
        // three sums are updated by differences. That of the values is, not in QUADPACK, made again from the list where it
        // lost its digits. Those of the errors (errsum; erlarg, of the larger subintervals) and the tolerance ertest stay as in
        // QUADPACK, also where a huge value has left rounding errors in them: these keep the run going, and without them it
        // loses narrow peaks that QUADPACK finds (SPEC.md, difference 1; check/peaks.py)
        let mut area = result;
        let mut erlarg = errsum;
        // the sum of mags, and the largest one since area was made
        let mut size: f64 = mags.iter().sum();
        let mut peak = size;
        // how many subintervals have a value or an error that isn't finite
        let odd = |v: f64, e: f64| usize::from(!(v.is_finite() && e.is_finite()));
        let mut bad: usize = r.rlist.iter().zip(&r.elist).map(|(v, e)| odd(*v, *e)).sum();
        abserr = f64::MAX;
        let mut rank = 0;
        let (mut ktmin, mut extrap, mut noext) = (0, false, false);
        let (mut roundoff1, mut roundoff2, mut roundoff3, mut roundoff_table) = (0, 0, 0, false);
        let (mut ertest, mut correc) = (errbnd, 0.0);
        let mut small = 0.0;
        let mut levmax = 1;
        // the value is the sum of rlist
        let mut sum = false;

        while r.last() < limit {
            let last = r.last();
            let (a1, b2) = (r.alist[at], r.blist[at]);
            let mid = middle(a1, b2);
            let erlast = errmax;
            let (l1, l2) = (apply(a1, mid)?, apply(mid, b2)?);
            r.neval += 2 * points;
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
            let mut depth = 0;
            if levels {
                depth = r.level[at].saturating_add(1);
                r.level[at] = depth;
                push(&mut r.level, depth)?;
            }
            if roundoff1 + roundoff2 >= 10 || roundoff3 >= 20 {
                ier = 2;
            }
            if roundoff2 >= 5 {
                roundoff_table = true;
            }
            if last + 1 == limit {
                ier = 1;
            }
            if f64::max(a1.abs(), b2.abs()) <= (1.0 + 100.0 * EPS) * (mid.abs() + 1000.0 * f64::MIN_POSITIVE) {
                ier = 4;
            }
            // the half with the larger error stays in its place
            let (stay, go) = if l2.abserr > l1.abserr { ((mid, b2, l2), (a1, mid, l1)) } else { ((a1, mid, l1), (mid, b2, l2)) };
            (r.alist[at], r.blist[at], r.rlist[at], r.elist[at]) = (stay.0, stay.1, stay.2.value, stay.2.abserr);
            push(&mut r.alist, go.0)?;
            push(&mut r.blist, go.1)?;
            push(&mut r.rlist, go.2.value)?;
            push(&mut r.elist, go.2.abserr)?;
            mags[at] = stay.2.resabs;
            push(&mut mags, go.2.resabs)?;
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
            if last == 2 && !levels {
                small = 0.75 * half_length(ends[0], ends[1]).abs();
                erlarg = errsum;
                ertest = errbnd;
                table.append(area);
                continue;
            }
            if noext {
                continue;
            }
            let large = |r: &Integral, i: usize| if levels { r.level[i] < levmax } else { (r.blist[i] - r.alist[i]).abs() > small };
            erlarg -= erlast;
            if if levels { depth < levmax } else { (mid - a1).abs() > small } {
                erlarg += error12;
            }
            if !erlarg.is_finite() && bad == 0 {
                // a NaN or an infinity was taken back
                erlarg = (0..last).filter(|i| large(&r, *i)).map(|i| r.elist[i]).sum();
            }
            if !extrap {
                // is the interval to be cut next one of the smallest?
                if large(&r, at) {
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
                    if large(&r, at) {
                        found = true;
                        break;
                    }
                    rank += 1;
                }
                if found {
                    continue;
                }
            }
            table.append(area);
            if table.len() > 2 {
                let (reseps, abseps) = table.extrapolate();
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
                    if abserr < ertest || !levels && abserr == ertest {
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
            levmax += 1;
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
                        // (QUADPACK adds correc also where rounding errors made it negative)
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
                    if 0.01 > q || q > 100.0 || errsum > area.abs() {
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
        r.ordered = if r.last() > limit / 2 + 2 { limit + 1 - r.last() } else { r.last() };
    }
    r.iord.try_reserve_exact(iord.len()).map_err(|_| Error::Memory)?;
    r.iord.extend(iord.iter().map(|i| *i as usize));
    r.value = result;
    r.abserr = abserr;
    r.neval += points * first as u64;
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
    if levels {
        r.ndin = ndin;
    }
    Ok(r)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ends() {
        assert!(within(1.0, 1.0, 1.0) && within(1.0 + 1e-10, 1.0 + 1e-10, 1.0));
        assert!(!within(1.0 + 1e-8, 0.5, 1.0) && !within(0.5, 1.0 + 1e-8, 1.0));
        assert_eq!([final_error(0.51, 1.0), final_error(0.49, 1.0), final_error(3.0, 1.0)], [0.51, 1.0, 3.0]);
        assert_eq!(final_error(f64::NAN, f64::INFINITY), f64::INFINITY);
    }
}
