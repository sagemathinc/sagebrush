//! The trial approximation: r of type (m,k) with w(f-r)(x_i) = (-1)^i h on a reference.

use crate::approx::{clenshaw, scale_exp, Approx};
use crate::dd::{pow2, Dd, Xd};
use crate::linalg::{dot, eigen, orthonormalize, Mat};
use crate::{Error, Ticker};

pub(crate) struct Trial {
    pub r: Approx,
    pub h: Dd,
}

/// Why there is no trial approximation on this reference.
#[derive(Debug)]
pub(crate) enum NoTrial {
    /// Every solution has a denominator that changes sign on the reference.
    Poles,
    /// The numbers left the range of doubles or the matrix was numerically singular.
    Numbers,
    Stop(Error),
}

impl From<Error> for NoTrial {
    fn from(e: Error) -> NoTrial {
        NoTrial::Stop(e)
    }
}

/// `count` indices spread evenly over 0..n (the odd ones if n = 2 count).
fn spread(n: usize, count: usize) -> Vec<usize> {
    // (n * count can be above 2^32, the largest usize of a 32-bit machine)
    (0..count as u64).map(|j| ((2 * j + 1) * n as u64 / (2 * count as u64)) as usize).collect()
}

/// The columns g_i prod_{l != j} (x_i - t_l)/H, j = 0..t.len(), each scaled by a power of two:
/// a basis of the polynomials of degree < t.len() on x, with row weights g; orthonormalized.
fn weighted_basis(x: &[f64], g: &[Xd], t: &[f64], hinv: f64, ticks: &Ticker) -> Result<Mat<Dd>, NoTrial> {
    let mut q = Mat::<Dd>::zeros(x.len(), t.len());
    for (j, tj) in t.iter().enumerate() {
        let others: Vec<f64> = t.iter().copied().filter(|z| z != tj).collect();
        ticks.tick(x.len() * t.len())?;
        let col: Vec<Xd> = x
            .iter()
            .zip(g)
            .map(|(xi, gi)| {
                if others.contains(xi) {
                    Xd { v: Dd::ZERO, e: 0 }
                } else {
                    product(*xi, &others, hinv).mulx(*gi)
                }
            })
            .collect();
        for (i, v) in normalized(&col).ok_or(NoTrial::Numbers)?.into_iter().enumerate() {
            q.set(i, j, v);
        }
    }
    if orthonormalize(&mut q, ticks)? { Ok(q) } else { Err(NoTrial::Numbers) }
}

/// `count` of the points x where interpolation in the weighted space of `weighted_basis` is well
/// conditioned: rows of an orthonormal basis chosen by Gram-Schmidt with pivoting (the
/// largest remaining row first), starting from evenly spread ones, twice.
fn support(x: &[f64], g: &[Xd], count: usize, hinv: f64, ticks: &Ticker) -> Result<Vec<f64>, NoTrial> {
    let mut t: Vec<f64> = spread(x.len(), count).into_iter().map(|i| x[i]).collect();
    for _ in 0..2 {
        let q = weighted_basis(x, g, &t, hinv, ticks)?;
        let mut rows: Vec<Vec<f64>> = (0..x.len()).map(|i| (0..count).map(|j| q.at(i, j).hi).collect()).collect();
        let mut picked = vec![false; x.len()];
        for _ in 0..count {
            ticks.tick(x.len() * count / 4)?;
            let size = |r: &Vec<f64>| r.iter().map(|v| v * v).sum::<f64>();
            let i = (0..x.len()).filter(|i| !picked[*i]).max_by(|i, j| size(&rows[*i]).total_cmp(&size(&rows[*j]))).ok_or(NoTrial::Numbers)?;
            picked[i] = true;
            let norm = size(&rows[i]).sqrt();
            if !(norm > 0.0) {
                return Err(NoTrial::Numbers);
            }
            let u: Vec<f64> = rows[i].iter().map(|v| v / norm).collect();
            for (r, _) in rows.iter_mut().zip(&picked).filter(|(_, p)| !**p) {
                let c: f64 = r.iter().zip(&u).map(|(a, b)| a * b).sum();
                r.iter_mut().zip(&u).for_each(|(a, b)| *a -= c * b);
            }
        }
        t = x.iter().zip(&picked).filter(|(_, p)| **p).map(|(z, _)| *z).collect();
    }
    Ok(t)
}

/// prod over the points z != x of (x-z)/H.
fn product(x: f64, zs: &[f64], hinv: f64) -> Xd {
    zs.iter().filter(|z| **z != x).fold(Xd::ONE, |p, z| p.mul(Dd::diff(x, *z).mul_pow2(hinv)))
}

/// Divide out a common power of two; None if something is not finite or all is zero.
fn normalized(c: &[Xd]) -> Option<Vec<Dd>> {
    let e = c.iter().filter(|x| !x.is_zero()).map(|x| x.e + crate::dd::ilogb(x.v.hi)).max()?;
    let v: Vec<Dd> = c.iter().map(|x| x.v.ldexp(x.e - e)).collect();
    v.iter().all(|x| x.is_finite()).then_some(v)
}

/// x: the reference, increasing, m+k+2 points; f, w: the values there.
pub(crate) fn trial(
    (a, b): (f64, f64),
    (m, k): (usize, usize),
    x: &[f64],
    f: &[Dd],
    w: &[f64],
    cancel: &dyn Fn() -> bool,
) -> Result<Trial, NoTrial> {
    let n = x.len();
    let he = scale_exp(a, b);
    let hinv = pow2(-he);
    let ticks = Ticker::new(cancel);
    let stop = || if cancel() { Err(NoTrial::Stop(Error::Cancelled)) } else { Ok(()) };
    // 1/|u_i| = |prod_{j != i} (x_i - x_j)/H|
    let mut uinv = Vec::with_capacity(n);
    for (i, xi) in x.iter().enumerate() {
        if i % 64 == 0 {
            stop()?;
        }
        ticks.tick(n)?;
        let p = product(*xi, x, hinv);
        uinv.push(Xd { v: p.v.abs(), e: p.e });
    }
    if k == 0 {
        return polynomial((a, b), m, x, f, w, &uinv, he, cancel);
    }

    // rows scaled by g_i = sqrt(|u_i|/w_i)
    let g: Vec<Xd> = uinv.iter().zip(w).map(|(p, wi)| Xd::ONE.divx(p.mul(Dd::from(*wi))).sqrt()).collect();
    // For m = k the support points are every second reference point (Filip et al., Section 4).
    // Otherwise they are chosen among the reference points for p and q separately.
    let (s, t) = if m == k {
        let s: Vec<f64> = spread(n, m + 1).into_iter().map(|i| x[i]).collect();
        (s.clone(), s)
    } else {
        let s = support(x, &g, m + 1, hinv, &ticks)?;
        stop()?;
        (s, support(x, &g, k + 1, hinv, &ticks)?)
    };
    stop()?;
    // r with the values qv > 0 of q and pv of p on the reference
    let build = |qv: &[Xd], pv: &[Xd], h: Dd| -> Result<Trial, NoTrial> {
        // the support points are reference points
        let at = |v: &[Xd], z: f64, on: &[f64]| {
            let i = x.partition_point(|c| *c < z).min(n - 1);
            if v[i].is_zero() {
                v[i]
            } else {
                v[i].divx(product(z, on, hinv))
            }
        };
        let beta: Vec<Xd> = t.iter().map(|z| at(qv, *z, &t)).collect();
        let alpha: Vec<Xd> = s.iter().map(|z| at(pv, *z, &s)).collect();
        // one common power of two for both
        let top = beta.iter().map(|v| v.e).max().unwrap_or(0);
        let fix = |v: &[Xd]| -> Vec<Dd> { v.iter().map(|c| c.v.ldexp(c.e - top)).collect() };
        let (alpha, beta) = (fix(&alpha), fix(&beta));
        if !alpha.iter().chain(&beta).all(|v| v.is_finite()) {
            return Err(NoTrial::Numbers);
        }
        let (num_support, den_support) = (s.clone(), t.clone());
        let r = Approx { a, b, m, k, scale_exp: he, num_support, alpha, den_support, beta, cheb: None };
        Ok(Trial { r, h })
    };
    if f.iter().all(|v| v.hi == 0.0) {
        // r = 0, h = 0: every q would do, and the matrix below is 0
        return build(&vec![Xd::ONE; n], &vec![Xd { v: Dd::ZERO, e: 0 }; n], Dd::ZERO);
    }
    let q = weighted_basis(x, &g, &t, hinv, &ticks)?;
    stop()?;
    // Q^T diag((-1)^i w_i f_i) Q
    let wf: Vec<Dd> =
        (0..n).map(|i| if i % 2 == 0 { f[i].scale(w[i]) } else { -f[i].scale(w[i]) }).collect();
    let cols: Vec<Vec<Dd>> = (0..=k).map(|j| (0..n).map(|i| q.at(i, j)).collect()).collect();
    let mut mat = Mat::<Dd>::zeros(k + 1, k + 1);
    for i in 0..=k {
        let wq: Vec<Dd> = cols[i].iter().zip(&wf).map(|(c, d)| *c * *d).collect();
        for j in i..=k {
            ticks.tick(n)?;
            let v = dot(&wq, &cols[j]);
            mat.set(i, j, v);
            mat.set(j, i, v);
        }
    }
    if !mat.v.iter().all(|v| v.is_finite()) {
        return Err(NoTrial::Numbers);
    }
    stop()?;
    let (vals, vecs) = eigen(&mat, &ticks)?;
    stop()?;
    for (c, h) in vals.iter().enumerate() {
        ticks.tick(n * (k + 1))?;
        // the denominator on the reference, times g_i
        let y: Vec<Dd> = (0..=k).map(|j| vecs.at(j, c)).collect();
        let qg: Vec<Dd> = (0..n).map(|i| (0..=k).fold(Dd::ZERO, |z, j| z + q.at(i, j) * y[j])).collect();
        let sign = if qg[0].hi < 0.0 { -1.0 } else { 1.0 };
        if !qg.iter().all(|v| v.hi * sign > 0.0) {
            continue;
        }
        let qv: Vec<Xd> = (0..n).map(|i| Xd::new(qg[i].mul_pow2(sign)).divx(g[i])).collect();
        let pv: Vec<Xd> = (0..n)
            .map(|i| {
                let e = h.scale(if i % 2 == 0 { 1.0 } else { -1.0 }) / Dd::from(w[i]);
                let p = f[i] - e;
                if p.hi == 0.0 {
                    Xd { v: Dd::ZERO, e: 0 }
                } else {
                    qv[i].mulx(Xd::new(p))
                }
            })
            .collect();
        return build(&qv, &pv, *h);
    }
    Err(NoTrial::Poles)
}

/// The case k = 0: h from the closed formula, then the Chebyshev coefficients.
#[allow(clippy::too_many_arguments)]
fn polynomial(
    (a, b): (f64, f64),
    m: usize,
    x: &[f64],
    f: &[Dd],
    w: &[f64],
    uinv: &[Xd],
    he: i64,
    cancel: &dyn Fn() -> bool,
) -> Result<Trial, NoTrial> {
    let n = x.len();
    let hinv = pow2(-he);
    let ticks = Ticker::new(cancel);
    let u = normalized(&uinv.iter().map(|p| Xd::ONE.divx(*p)).collect::<Vec<_>>()).ok_or(NoTrial::Numbers)?;
    let (mut num, mut den) = (Dd::ZERO, Dd::ZERO);
    for i in 0..n {
        let uf = u[i] * f[i];
        num = if i % 2 == 0 { num + uf } else { num - uf };
        den = den + u[i] / Dd::from(w[i]);
    }
    let h = num / den;
    let p: Vec<Dd> =
        (0..n).map(|i| f[i] - h.scale(if i % 2 == 0 { 1.0 } else { -1.0 }) / Dd::from(w[i])).collect();
    // signed barycentric weights on all m+2 points: the interpolant has degree <= m
    let wts: Vec<Dd> = u.iter().enumerate().map(|(i, v)| if i % 2 == 0 { *v } else { -*v }).collect();
    let value = |z: f64| -> Dd {
        let (mut s0, mut s1) = (Dd::ZERO, Dd::ZERO);
        for i in 0..n {
            let d = Dd::diff(z, x[i]).mul_pow2(hinv);
            if d.hi == 0.0 {
                return p[i];
            }
            let c = wts[i] / d;
            s0 = s0 + c;
            s1 = s1 + c * p[i];
        }
        s1 / s0
    };
    // m+1 Chebyshev points; the discrete cosine sum in doubles, corrected by its residuals
    let nodes = m + 1;
    let step = std::f64::consts::PI / (2 * nodes) as f64;
    let cosine: Vec<f64> = (0..4 * nodes).map(|i| (i as f64 * step).cos()).collect();
    let xs: Vec<f64> = (0..nodes).map(|i| point(a, b, cosine[2 * i + 1])).collect();
    let mut vals = Vec::with_capacity(nodes);
    for (i, z) in xs.iter().enumerate() {
        if i % 64 == 0 && cancel() {
            return Err(NoTrial::Stop(Error::Cancelled));
        }
        ticks.tick(2 * n)?;
        vals.push(value(*z));
    }
    let width = Dd::diff(b, a);
    let ys: Vec<Dd> = xs.iter().map(|z| (Dd::diff(*z, a) + Dd::diff(*z, b)) / width).collect();
    let mut c = vec![Dd::ZERO; nodes];
    let mut last = f64::INFINITY;
    for _ in 0..6 {
        if cancel() {
            return Err(NoTrial::Stop(Error::Cancelled));
        }
        let mut res: Vec<f64> = Vec::with_capacity(nodes);
        for (y, v) in ys.iter().zip(&vals) {
            ticks.tick(nodes)?;
            res.push((*v - clenshaw(&c, *y)).hi);
        }
        let size = res.iter().fold(0.0, |s: f64, r| s.max(r.abs()));
        if !size.is_finite() {
            return Err(NoTrial::Numbers);
        }
        if size == 0.0 || size > 0.5 * last {
            break;
        }
        last = size;
        for (j, cj) in c.iter_mut().enumerate() {
            ticks.tick(nodes / 4)?;
            let mut s = 0.0;
            for (i, r) in res.iter().enumerate() {
                s += r * cosine[((2 * i as u64 + 1) * j as u64 % (4 * nodes as u64)) as usize];
            }
            *cj = *cj + Dd::from(s * if j == 0 { 1.0 } else { 2.0 } / nodes as f64);
        }
    }
    // The barycentric form is computed from this series, on the same Chebyshev points: reference points can be
    // neighbouring doubles (at a jump of f), and then the rounding of the values there is much enlarged.
    let mut s: Vec<f64> = xs.iter().rev().copied().collect();
    if !s.windows(2).all(|p| p[0] < p[1]) {
        // hardly more doubles than points in [a,b]: any different points are well apart
        s = spread(n, nodes).into_iter().map(|i| x[i]).collect();
    }
    let lone = s[nodes / 2];
    let mut alpha: Vec<Xd> = Vec::with_capacity(nodes);
    for z in &s {
        ticks.tick(2 * nodes)?;
        let v = clenshaw(&c, (Dd::diff(*z, a) + Dd::diff(*z, b)) / width);
        alpha.push(if v.hi == 0.0 { Xd { v: Dd::ZERO, e: 0 } } else { Xd::new(v).divx(product(*z, &s, hinv)) });
    }
    let top = alpha.iter().map(|v| v.e).max().unwrap_or(0).max(0);
    let alpha: Vec<Dd> = alpha.iter().map(|v| v.v.ldexp(v.e - top)).collect();
    let beta = vec![Dd::ONE.ldexp(-top)];
    if !alpha.iter().chain(&c).all(|v| v.is_finite()) || !h.is_finite() {
        return Err(NoTrial::Numbers);
    }
    let r = Approx {
        a,
        b,
        m,
        k: 0,
        scale_exp: he,
        num_support: s,
        alpha,
        den_support: vec![lone],
        beta,
        cheb: Some(c),
    };
    Ok(Trial { r, h })
}

/// The point of [a,b] with Chebyshev coordinate y in [-1,1], measured from the nearer end.
pub(crate) fn point(a: f64, b: f64, y: f64) -> f64 {
    let w = b - a;
    let x = if y >= 0.0 { b - 0.5 * w * (1.0 - y) } else { a + 0.5 * w * (1.0 + y) };
    x.clamp(a, b)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn support_of_a_polynomial_on_very_few_doubles() {
        // [a,b] holds 12 doubles, all in the reference; the 11 Chebyshev points round to fewer than 11 different ones
        let x: Vec<f64> = (0..12).map(|i| 1.0 + i as f64 * f64::EPSILON).collect();
        let f: Vec<Dd> = (0..12).map(|i| Dd::from((i * i % 7) as f64)).collect();
        let r = trial((x[0], x[11]), (10, 0), &x, &f, &[1.0; 12], &|| false).unwrap().r;
        assert!(r.num_support.windows(2).all(|p| p[0] < p[1]), "{:?}", r.num_support);
        for z in &x {
            let d = (r.eval_dd(*z) - r.eval_barycentric(*z)).abs().hi;
            assert!(d < 1e-27, "{d:e}");
        }
    }
}
