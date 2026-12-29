//! The SVD of a real upper bidiagonal matrix by implicit zero-shift QR (Demmel and Kahan 1990; the order of the steps,
//! the shifts and the tolerances are LAPACK's dbdsqr): every singular value to high relative accuracy.

use crate::rot::{lartg, las2, lasv2, Cols};
use crate::scalar::Ctx;
use crate::types::{zeros, SvdError};

const EPS: f64 = f64::EPSILON / 2.0;
/// The relative tolerance: max(10, min(100, eps^(-1/8))) eps.
const TOL: f64 = 98.70141282000245 * EPS;
const MAXITR: f64 = 6.0;

/// B = U S V^T, B upper bidiagonal with diagonal d and superdiagonal e. On return d holds S, descending; the columns of
/// `u` and `v` have been multiplied by U and V on the right.
pub(crate) fn bdsqr(cx: &Ctx, d: &mut [f64], e: &mut [f64], u: &mut Cols, v: &mut Cols) -> Result<(), SvdError> {
    let n = d.len();
    if n > 1 {
        iterate(cx, d, e, u, v)?;
    }
    for i in 0..n {
        if d[i] < 0.0 {
            d[i] = -d[i];
            if v.rows > 0 {
                v.negate(i);
            }
        } else if d[i] == 0.0 {
            d[i] = 0.0; // (no negative zero)
        }
    }
    if u.rows == 0 && v.rows == 0 {
        d.sort_unstable_by(|a, b| b.total_cmp(a));
        return Ok(());
    }
    // a selection sort: one swap per vector
    for i in 0..n.saturating_sub(1) {
        let last = n - 1 - i;
        let mut k = 0;
        for j in 1..=last {
            if d[j] <= d[k] {
                k = j;
            }
        }
        if k != last {
            d.swap(k, last);
            u.swap(k, last);
            v.swap(k, last);
        }
    }
    Ok(())
}

fn iterate(cx: &Ctx, d: &mut [f64], e: &mut [f64], u: &mut Cols, v: &mut Cols) -> Result<(), SvdError> {
    let n = d.len();
    let vectors = u.rows > 0 || v.rows > 0;
    let mut right = zeros::<(f64, f64)>(if vectors { n } else { 0 })?;
    let mut left = zeros::<(f64, f64)>(if vectors { n } else { 0 })?;
    let nf = n as f64;
    // a lower bound of the least singular value
    let mut smin = d[0].abs();
    let mut mu = smin;
    for i in 1..n {
        if smin == 0.0 {
            break;
        }
        mu = d[i].abs() * (mu / (mu + e[i - 1].abs()));
        smin = smin.min(mu);
    }
    let thresh = (TOL * (smin / nf.sqrt())).max(MAXITR * nf * nf * f64::MIN_POSITIVE);
    let maxit = MAXITR * nf * nf;
    let mut iter = 0.0;
    let (mut oldll, mut oldm, mut down) = (usize::MAX, usize::MAX, true);
    // m: one past the last unconverged entry; the block worked on is ll..m
    let mut m = n;
    // (entries touched since the last cancel check)
    let mut work = 0usize;
    let cost = 1 + (u.rows + v.rows) / 4;
    while m > 1 {
        if work > 1 << 20 {
            cx.check()?;
            work = 0;
        }
        if iter > maxit {
            return Err(SvdError::NoConvergence);
        }
        // the unreduced block at the bottom
        let mut smax = d[m - 1].abs();
        let mut ll = m - 1;
        let mut split = false;
        while ll > 0 {
            let (ds, es) = (d[ll - 1].abs(), e[ll - 1].abs());
            if es <= thresh {
                e[ll - 1] = 0.0;
                split = true;
                break;
            }
            smax = smax.max(ds).max(es);
            ll -= 1;
        }
        work += 2 * (m - ll);
        if split && ll == m - 1 {
            m -= 1;
            continue;
        }
        if ll + 2 == m {
            let r = lasv2(d[ll], e[ll], d[ll + 1]);
            d[ll] = r.ssmax;
            e[ll] = 0.0;
            d[ll + 1] = r.ssmin;
            v.rot(ll, ll + 1, r.csr, r.snr);
            u.rot(ll, ll + 1, r.csl, r.snl);
            m -= 2;
            continue;
        }
        // a new block: chase from the larger end to the smaller
        if oldll == usize::MAX || ll >= oldm || m <= oldll {
            down = d[ll].abs() >= d[m - 1].abs();
        }
        // convergence tests, in that direction
        let mut sminl;
        let mut again = false;
        if down {
            if e[m - 2].abs() <= TOL * d[m - 1].abs() {
                e[m - 2] = 0.0;
                if vectors {
                    continue;
                }
                again = true;
            }
            let mut mu = d[ll].abs();
            sminl = mu;
            for i in ll..m - 1 {
                if e[i].abs() <= TOL * mu {
                    // (for values alone the test starts again below the split, and goes on: every negligible entry in one
                    // pass, so that n splits don't take n^2 steps; with vectors that is no cost, and the order is LAPACK's)
                    e[i] = 0.0;
                    again = true;
                    if vectors {
                        break;
                    }
                    mu = d[i + 1].abs();
                    continue;
                }
                mu = d[i + 1].abs() * (mu / (mu + e[i].abs()));
                sminl = sminl.min(mu);
            }
        } else {
            if e[ll].abs() <= TOL * d[ll].abs() {
                e[ll] = 0.0;
                if vectors {
                    continue;
                }
                again = true;
            }
            let mut mu = d[m - 1].abs();
            sminl = mu;
            for i in (ll..m - 1).rev() {
                if e[i].abs() <= TOL * mu {
                    e[i] = 0.0;
                    again = true;
                    if vectors {
                        break;
                    }
                    mu = d[i].abs();
                    continue;
                }
                mu = d[i].abs() * (mu / (mu + e[i].abs()));
                sminl = sminl.min(mu);
            }
        }
        if again {
            continue;
        }
        (oldll, oldm) = (ll, m);
        // the shift: zero if a shift would ruin the relative accuracy
        let mut shift = 0.0;
        if nf * TOL * (sminl / smax) > EPS.max(0.01 * TOL) {
            let sll;
            if down {
                sll = d[ll].abs();
                shift = las2(d[m - 2], e[m - 2], d[m - 1]).0;
            } else {
                sll = d[m - 1].abs();
                shift = las2(d[ll], e[ll], d[ll + 1]).0;
            }
            if sll > 0.0 && (shift / sll) * (shift / sll) < EPS {
                shift = 0.0;
            }
        }
        iter += (m - 1 - ll) as f64;
        let len = m - 1 - ll;
        work += 16 * len.saturating_mul(cost);
        if down {
            if shift == 0.0 {
                let (mut cs, mut ocs, mut osn) = (1.0, 1.0, 0.0);
                for i in ll..m - 1 {
                    let (c, s, r) = lartg(d[i] * cs, e[i]);
                    if i > ll {
                        e[i - 1] = osn * r;
                    }
                    cs = c;
                    let (oc, os, di) = lartg(ocs * r, d[i + 1] * s);
                    (ocs, osn, d[i]) = (oc, os, di);
                    if vectors {
                        right[i - ll] = (c, s);
                        left[i - ll] = (oc, os);
                    }
                }
                let h = d[m - 1] * cs;
                d[m - 1] = h * ocs;
                e[m - 2] = h * osn;
            } else {
                let mut f = ((d[ll].abs() - shift) * (1f64.copysign(d[ll]) + shift / d[ll])).clamp(-f64::MAX, f64::MAX);
                let mut g = e[ll];
                for i in ll..m - 1 {
                    let (cr, sr, r) = lartg(f, g);
                    if i > ll {
                        e[i - 1] = r;
                    }
                    f = cr * d[i] + sr * e[i];
                    e[i] = cr * e[i] - sr * d[i];
                    g = sr * d[i + 1];
                    d[i + 1] *= cr;
                    let (cl, sl, r) = lartg(f, g);
                    d[i] = r;
                    f = cl * e[i] + sl * d[i + 1];
                    d[i + 1] = cl * d[i + 1] - sl * e[i];
                    if i + 2 < m {
                        g = sl * e[i + 1];
                        e[i + 1] *= cl;
                    }
                    if vectors {
                        right[i - ll] = (cr, sr);
                        left[i - ll] = (cl, sl);
                    }
                }
                e[m - 2] = f;
            }
            if vectors {
                v.sweep(ll, &right[..len], false);
                u.sweep(ll, &left[..len], false);
            }
            if e[m - 2].abs() <= thresh {
                e[m - 2] = 0.0;
            }
        } else {
            if shift == 0.0 {
                let (mut cs, mut ocs, mut osn) = (1.0, 1.0, 0.0);
                for i in (ll + 1..m).rev() {
                    let (c, s, r) = lartg(d[i] * cs, e[i - 1]);
                    if i + 1 < m {
                        e[i] = osn * r;
                    }
                    cs = c;
                    let (oc, os, di) = lartg(ocs * r, d[i - 1] * s);
                    (ocs, osn, d[i]) = (oc, os, di);
                    if vectors {
                        left[i - ll - 1] = (c, -s);
                        right[i - ll - 1] = (oc, -os);
                    }
                }
                let h = d[ll] * cs;
                d[ll] = h * ocs;
                e[ll] = h * osn;
            } else {
                let mut f = ((d[m - 1].abs() - shift) * (1f64.copysign(d[m - 1]) + shift / d[m - 1])).clamp(-f64::MAX, f64::MAX);
                let mut g = e[m - 2];
                for i in (ll + 1..m).rev() {
                    let (cr, sr, r) = lartg(f, g);
                    if i + 1 < m {
                        e[i] = r;
                    }
                    f = cr * d[i] + sr * e[i - 1];
                    e[i - 1] = cr * e[i - 1] - sr * d[i];
                    g = sr * d[i - 1];
                    d[i - 1] *= cr;
                    let (cl, sl, r) = lartg(f, g);
                    d[i] = r;
                    f = cl * e[i - 1] + sl * d[i - 1];
                    d[i - 1] = cl * d[i - 1] - sl * e[i - 1];
                    if i > ll + 1 {
                        g = sl * e[i - 2];
                        e[i - 2] *= cl;
                    }
                    if vectors {
                        left[i - ll - 1] = (cr, -sr);
                        right[i - ll - 1] = (cl, -sl);
                    }
                }
                e[ll] = f;
            }
            if e[ll].abs() <= thresh {
                e[ll] = 0.0;
            }
            if vectors {
                v.sweep(ll, &right[..len], true);
                u.sweep(ll, &left[..len], true);
            }
        }
    }
    Ok(())
}
