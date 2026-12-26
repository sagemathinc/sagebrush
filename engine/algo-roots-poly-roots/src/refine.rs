//! Ehrlich-Aberth sweeps, Newton polygon starting points, clusters.
use crate::cert::{discs, Discs};
use crate::dd::{cexp, ldexp, pow2, taylor, Ext, Poly};
use crate::dense::companion_eigenvalues;
use crate::exact::is_multiple_root;
use crate::types::{poll, C64, Cancel, Error};

/// The current approximations. For real input `mate[i]` is the index of the conjugate (i itself for a real root), and
/// the structure is kept by every step; for complex input `mate` is empty.
#[derive(Clone)]
pub(crate) struct State {
    pub z: Vec<C64>,
    pub mate: Vec<usize>,
    /// proved multiple roots, never moved again
    pub exact: Vec<bool>,
}
impl State {
    pub fn new(z: Vec<C64>) -> State {
        let n = z.len();
        State { z, mate: Vec::new(), exact: vec![false; n] }
    }
    /// Real input: i is a real root, or the member of its pair that is moved (the other one follows).
    pub fn leads(&self, i: usize) -> bool {
        let j = self.mate[i];
        i == j || self.z[i].im > 0.0 || (self.z[i].im == 0.0 && i < j)
    }
    /// Structure from values where conjugates are exact and adjacent (what both real QR methods return).
    pub fn adjacent(z: Vec<C64>) -> State {
        let n = z.len();
        let mut mate: Vec<usize> = (0..n).collect();
        let mut i = 0;
        while i + 1 < n {
            if z[i].im != 0.0 && z[i + 1] == z[i].conj() {
                mate.swap(i, i + 1);
                i += 1;
            }
            i += 1;
        }
        let mut s = State { z, mate, exact: vec![false; n] };
        for i in 0..n {
            if s.mate[i] == i {
                s.z[i].im = 0.0;
            }
        }
        s
    }
    /// Gives real input its structure back: each value is matched with its conjugate or made real.
    pub fn symmetrize(z: Vec<C64>, cancel: Cancel) -> Result<State, Error> {
        let n = z.len();
        let mut s = State::new(z);
        s.mate = (0..n).collect();
        let mut free = vec![true; n];
        // (from the largest |im| relative to |z|: the clear pairs first)
        let mut o: Vec<usize> = (0..n).collect();
        let key = |c: C64| if c.is_zero() { 0.0 } else { c.im.abs() / c.abs() };
        o.sort_by(|&a, &b| key(s.z[b]).total_cmp(&key(s.z[a])));
        for &i in &o {
            if !free[i] {
                continue;
            }
            poll(cancel)?;
            free[i] = false;
            let zi = s.z[i];
            let mut best = (2.0 * zi.im.abs(), i);
            for j in 0..n {
                if free[j] {
                    let d = (s.z[j] - zi.conj()).abs();
                    if d < best.0 {
                        best = (d, j);
                    }
                }
            }
            let j = best.1;
            free[j] = false;
            if j == i {
                s.z[i].im = 0.0;
            } else {
                s.mate[i] = j;
                s.mate[j] = i;
                s.z[j] = zi.conj();
            }
        }
        Ok(s)
    }
}

/// 2^e A with A = sum over j != i of 1/(z_i - z_j), and e. Coincident values are skipped.
fn aberth_sum(z: &[C64], i: usize, moderate: bool) -> (C64, i64) {
    let w = z[i];
    if moderate {
        let part = |v: &[C64]| {
            const L: usize = 4;
            let (mut ar, mut ai) = ([0.0f64; L], [0.0f64; L]);
            let c = v.chunks_exact(L);
            let rest = c.remainder();
            for q in c {
                for k in 0..L {
                    let (dr, di) = (w.re - q[k].re, w.im - q[k].im);
                    let m = dr * dr + di * di;
                    let f = if m > 0.0 { 1.0 / m } else { 0.0 };
                    ar[k] += dr * f;
                    ai[k] -= di * f;
                }
            }
            for q in rest {
                let (dr, di) = (w.re - q.re, w.im - q.im);
                let m = dr * dr + di * di;
                if m > 0.0 {
                    ar[0] += dr / m;
                    ai[0] -= di / m;
                }
            }
            C64::new(ar.iter().sum(), ai.iter().sum())
        };
        return (part(&z[..i]) + part(&z[i + 1..]), 0);
    }
    let e = if w.is_zero() { -1070 } else { cexp(w) };
    let sc = |c: C64| C64::new(ldexp(c.re, -e), ldexp(c.im, -e));
    let w = sc(w);
    let mut s = C64::ZERO;
    for (j, &q) in z.iter().enumerate() {
        if j != i {
            let d = w - sc(q);
            if !d.is_zero() && d.is_finite() {
                s = s + C64::ONE.div(d);
            }
        }
    }
    (s, e)
}

pub(crate) fn moderate(z: &[C64]) -> bool {
    z.iter().all(|c| {
        let m = c.re.abs().max(c.im.abs());
        (1e-60..1e60).contains(&m)
    })
}

/// A part of z that is only rounding (an exact 0 in x^4 - 1, say) is set to 0 if p is no larger there.
fn snap(p: &Poly, z: C64, pair: bool) -> C64 {
    let tiny = |a: f64, b: f64| a != 0.0 && a.abs() <= b.abs() * pow2(-52);
    let t = if tiny(z.re, z.im) {
        C64::new(0.0, z.im)
    } else if tiny(z.im, z.re) && !pair {
        C64::new(z.re, 0.0)
    } else {
        return z;
    };
    let (a, b) = (p.eval(t), p.eval(z));
    if a.p.hi().is_zero() || Ext::new(a.abs_p(), a.e).le(Ext::new(b.abs_p(), b.e)) {
        t
    } else {
        z
    }
}

/// Sweeps without progress after which `sweeps` gives up. Progress: some root halves its smallest |p|/S so far.
const PATIENCE: usize = 12;

/// Limit of sweeps from starting values that may be far off. Inputs like (x+1)^n need about n/5.
pub(crate) fn long_run(n: usize) -> usize {
    (60 + n).min(1000)
}

/// At most `max` sweeps, fewer without progress. Returns true if every root met the stopping test.
pub(crate) fn sweeps(p: &Poly, s: &mut State, max: usize, cancel: Cancel) -> Result<bool, Error> {
    let n = s.z.len();
    let g = p.gamma();
    // sweeps a root has had with p below the error bound: a few more are allowed, since the bound is pessimistic
    let mut low = vec![0u8; n];
    let mut active: Vec<usize> =
        (0..n).filter(|&i| !s.exact[i] && (s.mate.is_empty() || s.leads(i))).collect();
    let mut least = vec![f64::INFINITY; n];
    let mut idle = 0;
    for _ in 0..max {
        if active.is_empty() {
            return Ok(true);
        }
        if idle >= PATIENCE {
            return Ok(false);
        }
        idle += 1;
        let md = moderate(&s.z);
        let mut next = Vec::with_capacity(active.len());
        for &i in &active {
            poll(cancel)?;
            let z = s.z[i];
            let v = p.eval(z);
            if v.eta() <= 0.5 * least[i] {
                least[i] = v.eta();
                idle = 0;
            }
            if v.abs_p() <= g * v.s {
                low[i] += 1;
                if low[i] > 8 || v.abs_p() <= pow2(-105) * v.s {
                    let pair = !s.mate.is_empty() && s.mate[i] != i;
                    s.z[i] = snap(p, z, pair);
                    if pair {
                        s.z[s.mate[i]] = s.z[i].conj();
                    }
                    continue;
                }
            }
            let (a, e) = aberth_sum(&s.z, i, md);
            let sc = |c: C64, k: i64| C64::new(ldexp(c.re, k), ldexp(c.im, k));
            // Two iterates close together, but not at a root: each step is about their distance, however small. That is no
            // sign of convergence, and they would part only by doubling it: they get a push.
            let glued = |nw: C64, st: C64| {
                let (a, b) = (nw.abs().min(z.abs()), st.abs());
                b < 1e-4 * a && a > 1e-6 * z.abs()
            };
            let step = match v.newton() {
                Some(nw) => {
                    let den = C64::ONE - sc(nw, -e) * a;
                    if den.is_zero() {
                        nw
                    } else {
                        let st = nw.div(den);
                        if glued(nw, st) {
                            let k = 1e-2 * nw.abs().min(z.abs());
                            let u = if st.is_zero() { nw } else { st.scale(1.0 / st.abs()).scale(nw.abs()) };
                            u.scale(k / nw.abs())
                        } else {
                            st
                        }
                    }
                }
                None if !a.is_zero() => sc(-C64::ONE.div(a), e),
                None => C64::new(z.abs() * 0.01, z.abs() * 0.003),
            };
            let mut t = z - step;
            if !t.is_finite() {
                // (a root near the largest binary64 number: start again from inside the range)
                t = z * C64::new(0.5, if s.mate.is_empty() || s.mate[i] != i { 0.05 } else { 0.0 });
            }
            if !s.mate.is_empty() {
                let j = s.mate[i];
                if j == i {
                    t.im = 0.0;
                } else {
                    t.im = t.im.abs();
                    s.z[j] = t.conj();
                }
            }
            s.z[i] = t;
            if !(step.abs() <= (f64::EPSILON * t.abs()).max(pow2(-1074))) {
                next.push(i);
            } else {
                let pair = !s.mate.is_empty() && s.mate[i] != i;
                s.z[i] = snap(p, t, pair);
                if pair {
                    s.z[s.mate[i]] = s.z[i].conj();
                }
            }
        }
        active = next;
    }
    Ok(active.is_empty())
}

/// The golden angle, 2 pi (1 - 1/phi): successive edges of the polygon are turned by it. When every edge has one root
/// ((x+1)^n), any stretch of moduli then has all directions, as the roots have. (With 2 pi/n, usual when there are few
/// edges, the points form one turn of a spiral, and the sweeps needed grow like n/5.)
const GOLDEN: f64 = 2.399963229728653;

/// ln of the largest binary64 number, rounded up.
const LN_MAX: f64 = 709.7828;

/// Points on the circles of the Newton polygon (Bini 1996; Bini and Robol 2014, §6). Lowest power first, ends nonzero.
pub(crate) fn polygon_starts(low: &[C64]) -> Result<Vec<C64>, Error> {
    let n = low.len() - 1;
    let l: Vec<f64> = low
        .iter()
        .map(|&c| {
            if c.is_zero() {
                f64::NEG_INFINITY
            } else {
                let e = cexp(c);
                C64::new(ldexp(c.re, -e), ldexp(c.im, -e)).abs().ln() + e as f64 * core::f64::consts::LN_2
            }
        })
        .collect();
    let mut hull: Vec<usize> = Vec::new();
    for k in 0..=n {
        if l[k] == f64::NEG_INFINITY {
            continue;
        }
        while hull.len() >= 2 {
            let (a, b) = (hull[hull.len() - 2], hull[hull.len() - 1]);
            if (l[b] - l[a]) * (k - a) as f64 <= (l[k] - l[a]) * (b - a) as f64 {
                hull.pop();
            } else {
                break;
            }
        }
        hull.push(k);
    }
    let mut z = Vec::with_capacity(n);
    let tau = core::f64::consts::TAU;
    for (q, w) in hull.windows(2).enumerate() {
        let m = w[1] - w[0];
        let lr = (l[w[0]] - l[w[1]]) / m as f64;
        // (a root of this edge is at least 1/(2n) of it; otherwise it may fit: start inside the range)
        if lr > LN_MAX + (2.0 * n as f64).ln() {
            return Err(Error::RootOverflow);
        }
        let r = lr.min(709.0).exp().max(1e-300);
        for j in 0..m {
            // (0.7: our own offset, off the real axis and the symmetric points of x^m - c)
            let t = (tau * (j as f64 / m as f64) + GOLDEN * q as f64) % tau + 0.7;
            z.push(C64::new(r * t.cos(), r * t.sin()));
        }
    }
    // largest first, as the eigenvalues usually come
    z.reverse();
    Ok(z)
}

/// Newton on p^(m-1) from c; then the Taylor coefficients 0..=m at the result.
#[allow(clippy::type_complexity)]
fn centre(
    p: &Poly,
    mut c: C64,
    m: usize,
    r: f64,
    cancel: Cancel,
) -> Result<Option<(C64, Vec<crate::dd::Cd>, Vec<f64>)>, Error> {
    let c0 = c;
    let Some(mut out) = taylor(p, c, m, cancel)? else { return Ok(None) };
    for _ in 0..6 {
        let (a, b) = (out.0[m - 1].hi(), out.0[m].hi().scale(m as f64));
        if b.is_zero() || a.is_zero() {
            break;
        }
        let k = cexp(b);
        let h = a.scale(pow2(-k)).div(b.scale(pow2(-k)));
        let mut t = c - h;
        if p.real && c.im == 0.0 {
            t.im = 0.0;
        }
        if !t.is_finite() || (t - c0).abs() > 4.0 * r + 1e-12 * c0.abs() {
            break;
        }
        if t == c {
            break;
        }
        let Some(next) = taylor(p, t, m, cancel)? else { return Ok(None) };
        c = t;
        out = next;
    }
    Ok(Some((c, out.0, out.1)))
}

/// Larger components are left to the sweeps and returned with their discs: the local problem costs O(n m + m^3).
const MAX_CLUSTER: usize = 100;

/// Replaces the approximations `ix` (one component of the discs, closed under conjugation or complex) by the roots of
/// the local polynomial. True if something changed.
fn split_cluster(p: &Poly, s: &mut State, ix: &[usize], d: &Discs, cancel: Cancel) -> Result<bool, Error> {
    let m = ix.len();
    if !(2..=MAX_CLUSTER).contains(&m) || m > p.deg() || ix.iter().any(|&i| s.exact[i]) {
        return Ok(false);
    }
    let on_axis = !s.mate.is_empty() && ix.iter().all(|i| ix.contains(&s.mate[*i]));
    if !s.mate.is_empty() && !on_axis && ix.iter().any(|i| ix.contains(&s.mate[*i])) {
        return Ok(false);
    }
    let f = 1.0 / m as f64;
    let mut c = ix.iter().fold(C64::ZERO, |a, &i| a + s.z[i].scale(f));
    if on_axis {
        c.im = 0.0;
    }
    let r = ix.iter().map(|&i| (s.z[i] - c).abs() + d.radius[i]).fold(0.0, f64::max);
    let Some((c, t, err)) = centre(p, c, m, r, cancel)? else { return Ok(false) };
    if t[m].hi().is_zero() {
        return Ok(false);
    }
    let noise: Vec<bool> = t.iter().zip(&err).map(|(v, e)| v.hi().abs() <= *e).collect();
    let mut exact = false;
    let mut c = c;
    if noise[..m].iter().all(|&x| x) {
        // tiny parts of the centre are rounding of an exact 0
        let snap = |x: f64| if x.abs() <= c.abs() * pow2(-50) { 0.0 } else { x };
        let c1 = C64::new(snap(c.re), snap(c.im));
        // The centre may have left the component: how often c would then be listed as a proved root, with the values
        // already proved there and, for the upper of two conjugate components, its mirror image. That often it must be one.
        let listed = |c: C64| {
            let mirror = !s.mate.is_empty() && !on_axis && c.im == 0.0;
            s.z.iter().zip(&s.exact).filter(|(z, e)| **e && **z == c).count() + if mirror { 2 * m } else { m }
        };
        if is_multiple_root(&p.orig, c1, listed(c1), cancel)? {
            c = c1;
            exact = true;
        } else if c1 != c && is_multiple_root(&p.orig, c, listed(c), cancel)? {
            exact = true;
        }
    }
    let mut new: Vec<C64> = Vec::with_capacity(m);
    if exact {
        new.resize(m, c);
    } else {
        let mut q: Vec<C64> =
            t.iter().zip(&noise).enumerate().map(|(k, (v, &z))| if z && k < m { C64::ZERO } else { v.hi() }).collect();
        while q[0].is_zero() {
            new.push(c);
            q.remove(0);
        }
        if q.len() > 1 {
            q.reverse();
            let h = match companion_eigenvalues(&q, cancel) {
                Ok(Some(h)) => h,
                Ok(None) | Err(Error::NoConvergence) => return Ok(false),
                Err(e) => return Err(e),
            };
            new.extend(h.iter().map(|&h| c + h));
        }
        if new.iter().any(|v| !v.is_finite()) {
            return Ok(false);
        }
    }
    // each member takes the nearest new value; a pair takes two members
    let mut ord = ix.to_vec();
    ord.sort_unstable();
    let old: Vec<C64> = ord.iter().map(|&i| s.z[i]).collect();
    let mut taken = vec![false; m];
    let mut k = 0;
    while k < m {
        let i = ord[k];
        let near = |want: &dyn Fn(usize) -> bool| {
            (0..m).filter(|&q| want(q)).min_by(|&a, &b| (new[a] - old[k]).abs().total_cmp(&(new[b] - old[k]).abs()))
        };
        let Some(q) = near(&|q| !taken[q]) else { break };
        taken[q] = true;
        s.exact[i] = exact;
        if on_axis && new[q].im != 0.0 {
            let up = C64::new(new[q].re, new[q].im.abs());
            let other = (0..m).find(|&o| !taken[o] && new[o] == new[q].conj());
            let (Some(o), true) = (other, k + 1 < m) else { return Ok(false) };
            taken[o] = true;
            let j = ord[k + 1];
            s.exact[j] = exact;
            s.z[i] = up;
            s.z[j] = up.conj();
            s.mate[i] = j;
            s.mate[j] = i;
            k += 2;
        } else {
            if on_axis {
                s.mate[i] = i;
            } else if !s.mate.is_empty() {
                let j = s.mate[i];
                s.z[j] = new[q].conj();
                s.exact[j] = exact;
            }
            s.z[i] = new[q];
            k += 1;
        }
    }
    Ok(true)
}

/// radius/|z|, with |z| at least the smallest normal number: below it a value has fewer bits.
fn relative(z: &C64, r: &f64) -> f64 {
    if *r == 0.0 {
        0.0
    } else {
        r / z.abs().max(f64::MIN_POSITIVE)
    }
}

fn quality(z: &[C64], d: &Discs) -> f64 {
    z.iter().zip(&d.radius).map(|(z, r)| relative(z, r).min(1.0)).sum()
}

/// Sweeps and cluster steps until every disc is isolated or nothing improves.
/// Returns the largest radius/|root| at the end.
pub(crate) fn refine(p: &Poly, s: &mut State, cancel: Cancel) -> Result<(f64, Discs), Error> {
    let mut settled = sweeps(p, s, 14, cancel)?;
    let mut d = discs(p, &s.z, &s.exact, cancel)?;
    let mut best = (quality(&s.z, &d), s.clone(), d.clone());
    let mut flat = 0;
    for _ in 0..10 {
        let mut groups: Vec<Vec<usize>> = vec![Vec::new(); s.z.len()];
        for (i, &c) in d.cluster.iter().enumerate() {
            groups[c].push(i);
        }
        let before = s.clone();
        let mut changed = false;
        for g in groups.iter().filter(|g| g.len() >= 2) {
            // (of two conjugate components, the upper one)
            if !s.mate.is_empty() && g.iter().all(|&i| s.mate[i] != i && s.z[i].im <= 0.0) {
                continue;
            }
            let keep = s.clone();
            if split_cluster(p, s, g, &d, cancel)? {
                changed = true;
            } else {
                *s = keep;
            }
        }
        // (all discs isolated, but some root still moving: more sweeps)
        if !changed && !settled {
            settled = sweeps(p, s, 40, cancel)?;
            changed = settled;
        } else if changed {
            settled = sweeps(p, s, 14, cancel)?;
        }
        if !changed || (s.z == before.z && s.exact == before.exact) {
            break;
        }
        d = discs(p, &s.z, &s.exact, cancel)?;
        let q = quality(&s.z, &d);
        flat = if q >= 0.5 * best.0 { flat + 1 } else { 0 };
        if q < best.0 || (q == best.0 && s.exact.iter().filter(|x| **x).count() > best.1.exact.iter().filter(|x| **x).count()) {
            best = (q, s.clone(), d.clone());
        }
        if flat >= 2 {
            break;
        }
    }
    *s = best.1;
    let d = best.2;
    let q = s.z.iter().zip(&d.radius).map(|(z, r)| relative(z, r)).fold(0.0, f64::max);
    Ok((q, d))
}

#[cfg(test)]
mod tests {
    use super::*;
    /// The starting points of SPEC.md §3: radii from the Newton polygon, angles 2 pi j/m + golden angle q + 0.7, last first.
    #[test]
    fn fixed_polygon_points() {
        let near = |z: C64, r: f64, t: f64| assert!((z - C64::new(r * t.cos(), r * t.sin())).abs() < 1e-14 * r, "{z:?}, right value {r} at {t}");
        // 64 + 0 x + 4 x^2 + x^3 (the point of x^2 is below the polygon); 1 - 8 x + 0 x^2 + 2 x^3 has edges 0-1 and 1-3
        let pi = core::f64::consts::PI;
        let r = |v: &[f64]| v.iter().map(|&x| C64::new(x, 0.0)).collect::<Vec<_>>();
        let z = polygon_starts(&r(&[64.0, 0.0, 4.0, 1.0])).unwrap();
        (0..3).for_each(|j| near(z[2 - j], 4.0, 0.7 + 2.0 * pi * j as f64 / 3.0));
        let z = polygon_starts(&r(&[1.0, -8.0, 0.0, 2.0])).unwrap();
        let g = pi * (3.0 - 5f64.sqrt());
        near(z[2], 0.125, 0.7);
        near(z[1], 2.0, 0.7 + g);
        near(z[0], 2.0, 0.7 + g + pi);
        // roots beyond binary64
        assert_eq!(polygon_starts(&r(&[1e200, 1e-200])), Err(Error::RootOverflow));
    }
    /// Two real values for x^2 + 1 can't get nearer: |p|/S is 1 at every real point. The sweeps give up after 12 idle ones.
    #[test]
    fn fixed_patience() {
        let p = Poly::new(&[C64::ONE, C64::ZERO, C64::ONE]);
        let mut s = State::adjacent(vec![C64::new(0.3, 0.0), C64::new(-2.0, 0.0)]);
        let k = core::cell::Cell::new(0);
        let f = || {
            k.set(k.get() + 1);
            false
        };
        assert_eq!(sweeps(&p, &mut s, 1000, Some(&f)), Ok(false));
        assert_eq!(k.get(), 2 * (1 + PATIENCE));
        assert_eq!((PATIENCE, long_run(40), long_run(5000)), (12, 100, 1000));
    }
    /// The centre of a cluster of m is the root of p^(m-1) near it: for (x-1)(x-1.1)(x+5) and m = 2 the root
    /// (sqrt(146.44) - 5.8)/6 of 3x^2 + 5.8x - 9.4.
    #[test]
    fn fixed_centre() {
        let p = Poly::new(&[5.5, -9.4, 2.9, 1.0].map(|x| C64::new(x, 0.0)));
        let (c, t, _) = centre(&p, C64::new(1.07, 0.0), 2, 0.1, None).unwrap().unwrap();
        assert!((c.re - (146.44f64.sqrt() - 5.8) / 6.0).abs() < 4e-16 && c.im == 0.0, "{c:?}");
        assert!(t[1].hi().re.abs() < 1e-15 && t.len() == 3);
    }
    /// A cluster whose centre runs to a double root outside it: that root is listed twice at most, not once more for the
    /// cluster (first case), nor by the cluster and its conjugate (second case).
    #[test]
    fn a_proved_root_is_not_listed_too_often() {
        let r = |v: &[f64]| v.iter().map(|&x| C64::new(x, 0.0)).collect::<Vec<_>>();
        let made = |z: Vec<C64>, mate: Vec<usize>, exact: Vec<bool>| State { z, mate, exact };
        // (x-1)^2 (x-2)(x-3); then (x-1)^2 (x^2+4)
        let cases = [
            (r(&[6.0, -17.0, 17.0, -7.0, 1.0]), made(r(&[1.0, 1.0, 1.01, 0.99]), vec![0, 1, 2, 3], vec![true, true, false, false]), [2, 3]),
            (
                r(&[4.0, -8.0, 5.0, -2.0, 1.0]),
                made([(1.01, 0.01), (0.99, 0.01), (1.01, -0.01), (0.99, -0.01)].map(|(x, y)| C64::new(x, y)).into(), vec![2, 3, 0, 1], vec![false; 4]),
                [0, 1],
            ),
        ];
        for (low, mut s, ix) in cases {
            let p = Poly::new(&low);
            let d = Discs { radius: vec![0.02; 4], cluster: vec![], size: vec![], beta: 0.0, val: vec![], node: vec![] };
            split_cluster(&p, &mut s, &ix, &d, None).unwrap();
            let n = s.z.iter().zip(&s.exact).filter(|(z, e)| **e && **z == C64::ONE).count();
            assert!(n <= 2, "{low:?}: listed {n} times, {:?}", s.z);
        }
    }
    /// Two values next to each other and far from the roots (2^-52 apart, so that the Aberth step is as small as that).
    #[test]
    fn close_values_do_not_stop() {
        for n in [3usize, 7, 20] {
            // x^n - 1, complex path
            let mut low = vec![C64::ZERO; n + 1];
            (low[0], low[n]) = (-C64::ONE, C64::ONE);
            let p = Poly::new(&low);
            let mut z = polygon_starts(&low).unwrap();
            z[0] = C64::new(0.5, 0.7);
            z[1] = C64::new(0.5, 0.7 + 2f64.powi(-53));
            let mut s = State::new(z);
            assert!(sweeps(&p, &mut s, 60, None).unwrap());
            assert!(s.z.iter().all(|&z| p.eval(z).eta() < 1e-14), "{n} {:?}", s.z);
        }
    }
}
