//! Damped Gauss-Newton with steps of least weighted norm for r(z) = 0,
//! some components of z being kept.

use crate::qr::{norm2, poll, Cancel, Qr};
use crate::{Error, Options, Reason};

/// Fills the residual (rows) at z.
pub(crate) type Res<'a, E> = dyn FnMut(&[f64], &mut [f64]) -> Result<(), E> + 'a;
/// Fills the columns it knows of the row-by-z.len() Jacobian (row-major:
/// row i at i * z.len()); returns which columns [a, b) are filled.
pub(crate) type Jac<'a, E> = dyn FnMut(&[f64], &mut [f64]) -> Result<Vec<(usize, usize)>, E> + 'a;

pub(crate) struct Problem<'a> {
    pub rows: usize,
    pub keep: &'a [bool],
    /// absolute tolerance and typical size, one for each component of z
    pub atol: &'a [f64],
    pub size: &'a [f64],
    /// whether the user gave that size
    pub given: &'a [bool],
    pub opt: &'a Options,
}

pub(crate) struct State {
    pub z: Vec<f64>,
    pub r: Vec<f64>,
    pub jac: Vec<f64>,
    pub scale: Vec<f64>,
    pub ratio: f64,
    tight: f64,
}

pub(crate) struct Out {
    pub at: State,
    pub rank: usize,
    pub iterations: usize,
    pub f_evals: usize,
    pub jac_evals: usize,
    pub failed: Option<Reason>,
    pub differences: bool,
    /// whether the user's Jacobian has the second half of the columns
    pub last_known: bool,
}

struct Count {
    f: usize,
    j: usize,
    differences: bool,
    last_known: bool,
}

fn finite(v: &[f64]) -> bool {
    v.iter().all(|x| x.is_finite())
}

/// |a| / b with 0/0 = 0
fn over(a: f64, b: f64) -> f64 {
    if a == 0.0 {
        0.0
    } else {
        a.abs() / b
    }
}

/// Do three differences at steps h, 8h, 64h show the same derivative, not 0, to a tenth?
/// Rounding errors can't: they grow like 1/h. Neither can a term in h^2.
fn plateau(a: f64, b: f64, c: f64) -> bool {
    let big = a.abs().max(b.abs()).max(c.abs());
    a != 0.0 && b != 0.0 && c != 0.0 && big.is_finite() && (a - b).abs() <= 0.1 * big && (b - c).abs() <= 0.1 * big && (a - c).abs() <= 0.1 * big
}

fn jacobian<E>(p: &Problem, f: &mut Res<E>, jac: &mut Option<Box<Jac<E>>>, z: &[f64], r0: &[f64], cnt: &mut Count, cancel: &mut Cancel) -> Result<Vec<f64>, Error<E>> {
    let (n, w) = (p.rows, z.len());
    let mut a = vec![0.0; n * w];
    let mut known = vec![];
    if let Some(j) = jac {
        cnt.j += 1;
        known = j(z, &mut a).map_err(Error::User)?;
        for i in 0..n {
            poll(cancel)?;
            for &(b, e) in &known {
                if !finite(&a[i * w + b..i * w + e]) {
                    return Err(Error::NonFiniteJacobian);
                }
            }
        }
    }
    cnt.last_known = known.iter().any(|&(_, e)| e == w);
    let mut x = z.to_vec();
    let (mut hi, mut lo) = (vec![0.0; n], vec![0.0; n]);
    for j in 0..w {
        if known.iter().any(|&(b, e)| b <= j && j < e) {
            continue;
        }
        poll(cancel)?;
        cnt.differences = true;
        // 2^-17, about the cube root of the rounding unit
        let mut h = 7.62939453125e-6 * z[j].abs().max(p.size[j]);
        let mut done = false;
        // (a difference that leaves the domain of F: one-sided, then a smaller step)
        for _ in 0..4 {
            let (up, dn) = (z[j] + h, z[j] - h);
            x[j] = up;
            hi.fill(f64::NAN);
            f(&x, &mut hi).map_err(Error::User)?;
            x[j] = dn;
            lo.fill(f64::NAN);
            f(&x, &mut lo).map_err(Error::User)?;
            cnt.f += 2;
            let (a1, b1, d) = match (finite(&hi), finite(&lo)) {
                (true, true) => (&hi[..], &lo[..], up - dn),
                (true, false) => (&hi[..], r0, up - z[j]),
                (false, true) => (r0, &lo[..], z[j] - dn),
                _ => (&hi[..], &lo[..], 0.0),
            };
            if d > 0.0 && d.is_finite() {
                for i in 0..n {
                    let q = a1[i] - b1[i];
                    // (a difference of rounding size is no dependence)
                    let noise = 4.0 * f64::EPSILON * a1[i].abs().max(b1[i].abs());
                    a[i * w + j] = if q.abs() <= noise { 0.0 } else { q / d };
                }
                done = (0..n).all(|i| a[i * w + j].is_finite());
                if done {
                    break;
                }
            }
            h /= 1024.0;
        }
        x[j] = z[j];
        if !done {
            return Err(Error::NonFiniteJacobian);
        }
    }
    // A step of about 2^-17 says nothing about an F that varies on the scale of a small
    // z_j. Where z_j is small and no size was given, a second look at that scale: SPEC.md,
    // "Small unknowns".
    for j in 0..w {
        let coarse = 7.62939453125e-6 * p.size[j];
        let h = 7.62939453125e-6 * z[j].abs().max(p.opt.rtol * z[j].abs() + p.atol[j]);
        if p.given[j] || known.iter().any(|&(b, e)| b <= j && j < e) || !(h > 0.0 && h < 0.5 * coarse) {
            continue;
        }
        poll(cancel)?;
        let mut look = |h: f64| -> Result<Vec<f64>, Error<E>> {
            let (up, dn) = (z[j] + h, z[j] - h);
            x[j] = up;
            hi.fill(f64::NAN);
            f(&x, &mut hi).map_err(Error::User)?;
            x[j] = dn;
            lo.fill(f64::NAN);
            f(&x, &mut lo).map_err(Error::User)?;
            x[j] = z[j];
            cnt.f += 2;
            Ok(hi.iter().zip(&lo).map(|(p, q)| (p - q) / (up - dn)).collect())
        };
        let mut seen = vec![look(h)?];
        let mut open: Vec<usize> = (0..n).filter(|&i| !((seen[0][i] - a[i * w + j]).abs() <= 1e-3 * seen[0][i].abs())).collect();
        let mut step = h;
        while !open.is_empty() {
            step *= 8.0;
            if !(step < 0.5 * coarse) {
                break;
            }
            seen.push(look(step)?);
            if seen.len() > 3 {
                seen.remove(0);
            }
            if let [d0, d1, d2] = &seen[..] {
                open.retain(|&i| {
                    let settled = plateau(d0[i], d1[i], d2[i]);
                    // (within a tenth of it the first difference is the better one)
                    if settled && !((a[i * w + j] - d1[i]).abs() <= 0.1 * d1[i].abs()) {
                        a[i * w + j] = d1[i];
                    }
                    !settled
                });
            }
        }
    }
    Ok(a)
}

fn state<E>(p: &Problem, f: &mut Res<E>, jac: &mut Option<Box<Jac<E>>>, z: Vec<f64>, r: Vec<f64>, cnt: &mut Count, cancel: &mut Cancel) -> Result<State, Error<E>> {
    let w = z.len();
    let a = jacobian(p, f, jac, &z, &r, cnt, cancel)?;
    let mut scale = vec![0.0; p.rows];
    let (mut ratio, mut tight) = (0.0f64, 0.0f64);
    for i in 0..p.rows {
        poll(cancel)?;
        let row = &a[i * w..(i + 1) * w];
        let (mut s, mut t) = (0.0, 0.0);
        for j in 0..w {
            if row[j] != 0.0 {
                s += row[j].abs() * z[j].abs();
                t += row[j].abs() * p.atol[j];
            }
        }
        scale[i] = p.opt.rtol * s + t;
        if !scale[i].is_finite() || !s.is_finite() {
            return Err(Error::NonFiniteJacobian);
        }
        ratio = ratio.max(over(r[i], scale[i]));
        tight = tight.max(over(r[i], 1e-14 * s));
    }
    Ok(State { z, r, jac: a, scale, ratio, tight })
}

pub(crate) fn solve<E>(p: &Problem, f: &mut Res<E>, mut jac: Option<Box<Jac<E>>>, z0: Vec<f64>, cancel: &mut Cancel) -> Result<Out, Error<E>> {
    let (n, w) = (p.rows, z0.len());
    let free: Vec<usize> = (0..w).filter(|&j| !p.keep[j]).collect();
    let m = free.len();
    let mut cnt = Count { f: 1, j: 0, differences: false, last_known: false };
    let mut r = vec![f64::NAN; n];
    f(&z0, &mut r).map_err(Error::User)?;
    if !finite(&r) {
        return Err(Error::NonFinite);
    }
    let mut cur = state(p, f, &mut jac, z0, r, &mut cnt, cancel)?;
    let rank_tol = if cnt.differences { 1e-8 } else { 16.0 * f64::EPSILON * (n + m) as f64 };
    let mut it = 0;
    let mut polished = 0;
    let (rank, failed) = loop {
        poll(cancel)?;
        // A = D J W, D the row scaling, W = diag(max(|z_j|, size_j)); its transpose, by columns
        let mut at = vec![0.0; m * n];
        let mut d = vec![1.0; n];
        let wt: Vec<f64> = free.iter().map(|&j| cur.z[j].abs().max(p.size[j])).collect();
        for i in 0..n {
            poll(cancel)?;
            let row = &cur.jac[i * w..(i + 1) * w];
            let c = &mut at[i * m..(i + 1) * m];
            for k in 0..m {
                c[k] = row[free[k]] * wt[k];
            }
            let big = c.iter().fold(0.0f64, |x, y| x.max(y.abs()));
            if !finite(c) {
                return Err(Error::NonFiniteJacobian);
            }
            if big > 0.0 {
                d[i] = big;
                c.iter_mut().for_each(|x| *x /= big);
            } else if cur.r[i] != 0.0 {
                d[i] = cur.r[i].abs();
            }
        }
        let qr = Qr::new(at, m, n, rank_tol, cancel)?;
        let rank = qr.rank;
        let pass = cur.ratio <= 1.0;
        if cur.tight <= 1.0 && pass || pass && polished >= p.opt.polish {
            break (rank, None);
        }
        let stop = |why: Reason| if pass { None } else { Some(why) };
        if it >= p.opt.max_iter {
            break (rank, stop(Reason::Iterations));
        }
        polished += pass as usize;
        it += 1;
        let b: Vec<f64> = cur.r.iter().zip(&d).map(|(x, y)| -x / y).collect();
        let phi = norm2(&b);
        let (u, au) = qr.min_norm(&b, cancel)?;
        // (its room is free before the next Jacobian takes as much)
        drop(qr);
        let stuck = if rank < n { Reason::Singular } else { Reason::Stagnation };
        let q = au / phi;
        if !(q > 1e-9) || !finite(&u) {
            break (rank, stop(stuck));
        }
        let mut s = 1.0;
        let mut next = None;
        for _ in 0..40 {
            let mut z = cur.z.clone();
            for k in 0..m {
                // (an unknown that doesn't move keeps its bits, -0 too)
                if u[k] != 0.0 {
                    z[free[k]] += s * (u[k] * wt[k]);
                }
            }
            if z == cur.z {
                break;
            }
            if finite(&z) {
                let mut r = vec![f64::NAN; n];
                f(&z, &mut r).map_err(Error::User)?;
                cnt.f += 1;
                if finite(&r) {
                    let t = norm2(&r.iter().zip(&d).map(|(x, y)| x / y).collect::<Vec<_>>());
                    if t <= phi * (1.0 - 2e-4 * s * (q * q).min(1.0)).sqrt() {
                        next = Some((z, r));
                        break;
                    }
                }
            }
            s *= 0.5;
        }
        let Some((z, r)) = next else { break (rank, stop(stuck)) };
        match state(p, f, &mut jac, z, r, &mut cnt, cancel) {
            // (an improvement of a point that passes must not lose the pass)
            Ok(new) if pass && !(new.ratio <= 1.0) => break (rank, None),
            Ok(new) => cur = new,
            Err(Error::NonFiniteJacobian) if pass => break (rank, None),
            Err(e) => return Err(e),
        }
    };
    Ok(Out { at: cur, rank, iterations: it, f_evals: cnt.f, jac_evals: cnt.j, failed, differences: cnt.differences, last_known: cnt.last_known })
}
