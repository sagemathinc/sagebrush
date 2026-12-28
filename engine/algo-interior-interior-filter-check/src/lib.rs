//! An independent check of answers to `min f(x), cl <= c(x) <= cu, xl <= x <= xu`, from values of f and c only.
//! It shares nothing with the solver: derivatives come from five-point differences (weights from Lagrange's
//! interpolation formula), definiteness from Jacobi's eigenvalue method on an explicit null space.

/// The problem, by values.
pub struct Nlp<'a> {
    pub f: &'a dyn Fn(&[f64]) -> f64,
    pub c: &'a dyn Fn(&[f64]) -> Vec<f64>,
    pub xl: &'a [f64],
    pub xu: &'a [f64],
    pub cl: &'a [f64],
    pub cu: &'a [f64],
}

/// What is allowed: violation, |grad f - J'y - z| relative to 1 + |grad f| (never to the multipliers: large ones that
/// cancel would excuse any gradient), multiplier times distance.
#[derive(Clone, Copy, Debug)]
pub struct Tol {
    pub feas: f64,
    pub dual: f64,
    pub compl: f64,
}

/// Weights w_k with p'(0) = sum w_k p(t_k) for polynomials of degree < len.
fn weights(t: &[f64]) -> Vec<f64> {
    let n = t.len();
    (0..n)
        .map(|k| {
            let den: f64 = (0..n).filter(|&j| j != k).map(|j| t[k] - t[j]).product();
            let num: f64 = (0..n).filter(|&i| i != k).map(|i| (0..n).filter(|&j| j != k && j != i).map(|j| -t[j]).product::<f64>()).sum();
            num / den
        })
        .collect()
}

/// Five points around x inside [l, u].
fn nodes(x: f64, l: f64, u: f64, rel: f64) -> Vec<f64> {
    let h = rel * x.abs().max(1.0);
    let raw: Vec<f64> = if x - 2.0 * h >= l && x + 2.0 * h <= u {
        vec![-2.0 * h, -h, 0.0, h, 2.0 * h]
    } else {
        let (s, room) = if u - x >= x - l { (1.0, u - x) } else { (-1.0, x - l) };
        let h = h.min(room / 4.0);
        (0..5).map(|k| s * h * k as f64).collect()
    };
    raw.iter().map(|t| (x + t) - x).collect()
}

/// Derivatives of a vector function: out[i][j] = d F_i / d x_j (NaN for a fixed variable: not asked for).
pub fn jacobian(f: &dyn Fn(&[f64]) -> Vec<f64>, x: &[f64], xl: &[f64], xu: &[f64], rel: f64) -> Vec<Vec<f64>> {
    let m = f(x).len();
    let mut out = vec![vec![0.0; x.len()]; m];
    let mut y = x.to_vec();
    for j in 0..x.len() {
        if xl[j] == xu[j] {
            out.iter_mut().for_each(|o| o[j] = f64::NAN);
            continue;
        }
        let t = nodes(x[j], xl[j], xu[j], rel);
        let w = weights(&t);
        for (t, w) in t.iter().zip(&w) {
            y[j] = x[j] + t;
            for (o, v) in out.iter_mut().zip(f(&y)) {
                o[j] += w * v;
            }
        }
        y[j] = x[j];
    }
    out
}

fn side(name: &str, i: usize, v: f64, l: f64, u: f64, mult: f64, tol: &Tol) -> Result<(), String> {
    if !(v.is_finite() && mult.is_finite()) {
        return Err(format!("{name}{i}: value {v}, multiplier {mult}"));
    }
    if v < l - tol.feas || v > u + tol.feas {
        return Err(format!("{name}{i} = {v} outside [{l}, {u}]"));
    }
    if l == u {
        return Ok(());
    }
    let gap = if mult > 0.0 { v - l } else { u - v };
    if mult != 0.0 && !gap.is_finite() {
        return Err(format!("{name}{i}: multiplier {mult} has the sign of a side that is infinite"));
    }
    if mult != 0.0 && (mult * gap).abs() > tol.compl && gap > 0.0 {
        return Err(format!("{name}{i}: multiplier {mult} at distance {gap}"));
    }
    Ok(())
}

/// Which of two step sizes gives the smaller residual: near a singularity the long step is useless, elsewhere the
/// short one is less accurate. Both are derivatives of the true functions, so a wrong point fails with both.
fn either(run: impl Fn(f64) -> Result<(), String>) -> Result<(), String> {
    run(1e-3).or_else(|_| run(1e-5)).or_else(|_| run(1e-6))
}

/// The first-order conditions with the signs of f - y'c - z'x. z may be NaN at a fixed variable.
pub fn kkt(p: &Nlp, x: &[f64], y: &[f64], z: &[f64], tol: Tol) -> Result<(), String> {
    if x.len() != p.xl.len() || z.len() != x.len() || y.len() != p.cl.len() {
        return Err("lengths".into());
    }
    let c = (p.c)(x);
    for i in 0..y.len() {
        side("c", i, c[i], p.cl[i], p.cu[i], y[i], &tol)?;
    }
    for j in 0..x.len() {
        if p.xl[j] < p.xu[j] {
            side("x", j, x[j], p.xl[j], p.xu[j], z[j], &tol)?;
        } else if x[j] != p.xl[j] {
            return Err(format!("fixed variable {j} moved"));
        }
    }
    either(|rel| stationary(p, x, y, z, tol, rel))
}

fn stationary(p: &Nlp, x: &[f64], y: &[f64], z: &[f64], tol: Tol, rel: f64) -> Result<(), String> {
    let g = jacobian(&|x| vec![(p.f)(x)], x, p.xl, p.xu, rel);
    let jac = jacobian(p.c, x, p.xl, p.xu, rel);
    for j in 0..x.len() {
        if p.xl[j] == p.xu[j] {
            continue;
        }
        let (mut r, size) = (g[0][j] - z[j], 1.0 + g[0][j].abs());
        for i in 0..y.len() {
            r -= jac[i][j] * y[i];
        }
        if !(r.abs() <= tol.dual * size) {
            return Err(format!("stationarity {j}: {r:e} against {size:e}"));
        }
    }
    Ok(())
}

/// The end of an infeasible problem: x inside its bounds, some c_i outside its sides by more than `tol.feas`, and
/// -y a gradient of the violation sum d_i * viol_i: y_i = d_i below, -d_i above, between 0 and those on a side,
/// 0 strictly inside; and J'y + z = 0 with z a bound multiplier. The weights d must be positive; only their ratios
/// count: they are divided by the largest one of a violated constraint first, and J'y + z is compared with 1.
pub fn violation_stationary(p: &Nlp, x: &[f64], y: &[f64], z: &[f64], d: &[f64], tol: Tol) -> Result<(), String> {
    if x.len() != p.xl.len() || z.len() != x.len() || y.len() != p.cl.len() || d.len() != y.len() {
        return Err("lengths".into());
    }
    let c = (p.c)(x);
    if c.len() != y.len() || !c.iter().chain(x).chain(y).chain(z).all(|v| v.is_finite()) || !d.iter().all(|v| v.is_finite() && *v > 0.0) {
        return Err("a value that isn't finite, or a weight that isn't positive".into());
    }
    let unit = (0..y.len()).filter(|&i| p.cl[i] - c[i] > tol.feas || c[i] - p.cu[i] > tol.feas).fold(0.0f64, |a, i| a.max(d[i]));
    if unit == 0.0 {
        return Err("no constraint is violated".into());
    }
    let scaled = |v: &[f64]| -> Vec<f64> { v.iter().map(|v| v / unit).collect() };
    let (y, z, d) = (&scaled(y)[..], &scaled(z)[..], &scaled(d)[..]);
    for i in 0..y.len() {
        let (below, above) = (p.cl[i] - c[i], c[i] - p.cu[i]);
        let (lo, hi) = if below > tol.feas {
            (d[i], d[i])
        } else if above > tol.feas {
            (-d[i], -d[i])
        } else {
            (if above > -tol.compl.sqrt() { -d[i] } else { 0.0 }, if below > -tol.compl.sqrt() { d[i] } else { 0.0 })
        };
        let e = tol.dual * d[i];
        if !(y[i] >= lo - e && y[i] <= hi + e) {
            return Err(format!("y{i} = {} isn't in the violation's gradient [{lo}, {hi}] (c = {})", y[i], c[i]));
        }
    }
    let jac = jacobian(p.c, x, p.xl, p.xu, 1e-3);
    for j in 0..x.len() {
        if x[j] < p.xl[j] || x[j] > p.xu[j] {
            return Err(format!("x{j} outside its bounds"));
        }
        if p.xl[j] == p.xu[j] {
            continue;
        }
        side("x", j, x[j], p.xl[j], p.xu[j], z[j], &tol)?;
        let r = (0..y.len()).fold(z[j], |r, i| r + jac[i][j] * y[i]);
        if !(r.abs() <= tol.dual) {
            return Err(format!("violation's gradient {j}: {r:e}"));
        }
    }
    Ok(())
}

/// Eigenvalues of a symmetric matrix (Jacobi rotations), unsorted.
pub fn eigenvalues(mut a: Vec<Vec<f64>>) -> Vec<f64> {
    let n = a.len();
    for _ in 0..60 {
        let mut off = 0.0;
        for p in 0..n {
            for q in p + 1..n {
                off += a[p][q] * a[p][q];
                if a[p][q] == 0.0 {
                    continue;
                }
                let t = 0.5 * (2.0 * a[p][q]).atan2(a[q][q] - a[p][p]);
                let (s, c) = t.sin_cos();
                for k in 0..n {
                    let (x, y) = (a[k][p], a[k][q]);
                    a[k][p] = c * x - s * y;
                    a[k][q] = s * x + c * y;
                }
                for k in 0..n {
                    let (x, y) = (a[p][k], a[q][k]);
                    a[p][k] = c * x - s * y;
                    a[q][k] = s * x + c * y;
                }
            }
        }
        if off < 1e-28 * (1.0 + (0..n).map(|i| a[i][i] * a[i][i]).sum::<f64>()) {
            break;
        }
    }
    (0..n).map(|i| a[i][i]).collect()
}

/// The quadratic model's certificate of a minimum: the smallest eigenvalue of H + sum_k S_k a_k a_k' on the null space
/// of the equations' gradients (infinity if that space is {0}; NaN if a number in it is). H is the Lagrangian's
/// Hessian, k runs over the sides with a multiplier m_k, at the distance d_k, with gradient a_k; S_k = 2 |m_k| / (1000 d_k).
/// Why: a step that moves away from side k by t in [0, 1000 d_k] costs |m_k| t >= S_k t^2 / 2. So a positive value
/// says that no such step lowers the model, but for the sum of the |m_k| d_k that is left at the sides themselves.
/// No side has to be called active or not, and other units of x and f don't change the sign.
/// A side with S_k |a_k|^2 above 1e6 max|H| is taken as an equation: that moves the value by about 1e-6 max|H| at most.
pub fn reduced_hessian(p: &Nlp, x: &[f64], y: &[f64], z: &[f64]) -> f64 {
    let n = x.len();
    let c = (p.c)(x);
    let mut jac = jacobian(p.c, x, p.xl, p.xu, 1e-3);
    // (a fixed variable is out of the null space: its derivatives aren't used)
    let fixed = |i: usize| p.xl[i] == p.xu[i];
    jac.iter_mut().for_each(|r| (0..n).filter(|&j| fixed(j)).for_each(|j| r[j] = 0.0));
    let lag = |x: &[f64]| (p.f)(x) - (p.c)(x).iter().zip(y).map(|(c, y)| if *y == 0.0 { 0.0 } else { c * y }).sum::<f64>();
    let mut h = jacobian(&|x| jacobian(&|x| vec![lag(x)], x, p.xl, p.xu, 3e-3)[0].clone(), x, p.xl, p.xu, 3e-3);
    let top = (0..n).flat_map(|i| (0..n).map(move |j| (i, j))).filter(|&(i, j)| !fixed(i) && !fixed(j)).fold(0.0f64, |a, (i, j)| a.max(h[i][j].abs()));
    let mut rows: Vec<Vec<f64>> = Vec::new();
    let mut side = |a: Vec<f64>, v: f64, l: f64, u: f64, m: f64| {
        let d = if m > 0.0 { v - l } else { u - v };
        let s = 2.0 * m.abs() / (1e3 * d);
        if l == u || (m != 0.0 && !(d > 0.0 && s * a.iter().map(|v| v * v).sum::<f64>() <= 1e6 * top)) {
            rows.push(a);
        } else if m != 0.0 {
            for i in 0..n {
                for j in 0..n {
                    h[i][j] += s * a[i] * a[j];
                }
            }
        }
    };
    for i in 0..y.len() {
        side(jac[i].clone(), c[i], p.cl[i], p.cu[i], y[i]);
    }
    for j in 0..n {
        side((0..n).map(|k| f64::from(k == j)).collect(), x[j], p.xl[j], p.xu[j], z[j]);
    }
    // an orthonormal basis: the rows first, then what the unit vectors add
    let mut q: Vec<Vec<f64>> = Vec::new();
    let mut rank = 0;
    for (k, r) in rows.iter().cloned().chain((0..n).map(|j| (0..n).map(|k| f64::from(k == j)).collect())).enumerate() {
        let s0 = r.iter().map(|v| v * v).sum::<f64>().sqrt();
        let mut r = r;
        for _ in 0..2 {
            for b in &q {
                let t: f64 = r.iter().zip(b).map(|(a, b)| a * b).sum();
                r.iter_mut().zip(b).for_each(|(a, b)| *a -= t * b);
            }
        }
        let s = r.iter().map(|v| v * v).sum::<f64>().sqrt();
        if s > 1e-7 * s0.max(1e-300) && q.len() < n {
            q.push(r.iter().map(|v| v / s).collect());
        }
        if k + 1 == rows.len() {
            rank = q.len();
        }
    }
    let z = &q[rank..];
    let red: Vec<Vec<f64>> = z
        .iter()
        .map(|a| z.iter().map(|b| (0..n).map(|i| (0..n).map(|j| if fixed(i) || fixed(j) { 0.0 } else { a[i] * 0.5 * (h[i][j] + h[j][i]) * b[j] }).sum::<f64>()).sum()).collect())
        .collect();
    // (f64::min would drop a NaN and call the Hessian positive definite)
    eigenvalues(red).into_iter().fold(f64::INFINITY, |a, e| if a.is_nan() || e.is_nan() { f64::NAN } else { a.min(e) })
}

#[cfg(test)]
mod tests {
    use super::*;
    const T: Tol = Tol { feas: 1e-6, dual: 1e-6, compl: 1e-6 };
    const INF: f64 = f64::INFINITY;

    /// min x0^2 + x1^2, x0 + x1 >= 1, x0 <= 0.25: x = (0.25, 0.75), y = 1.5, z0 = -1
    fn run(x: &[f64], y: f64, z: &[f64]) -> Result<(), String> {
        let (f, c) = (|x: &[f64]| x[0] * x[0] + x[1] * x[1], |x: &[f64]| vec![x[0] + x[1]]);
        kkt(&Nlp { f: &f, c: &c, xl: &[-INF, -INF], xu: &[0.25, INF], cl: &[1.0], cu: &[INF] }, x, &[y], z, T)
    }
    #[test]
    fn accepts_and_refuses() {
        run(&[0.25, 0.75], 1.5, &[-1.0, 0.0]).unwrap();
        assert!(run(&[0.25, 0.75], -1.5, &[-1.0, 0.0]).is_err(), "a multiplier of the wrong sign");
        assert!(run(&[0.25, 0.75], 1.5, &[1.0, 0.0]).is_err(), "a bound's multiplier of the wrong sign");
        assert!(run(&[0.25, 0.74], 1.48, &[-0.98, 0.0]).is_err(), "a violation of 1e-2");
        assert!(run(&[0.25, 0.76], 1.52, &[-1.02, 0.0]).is_err(), "not complementary");
        assert!(run(&[0.25, 0.75], 1.5, &[0.0, 0.0]).is_err(), "not stationary");
        assert!(run(&[0.25, f64::NAN], 1.5, &[-1.0, 0.0]).is_err());
    }
    #[test]
    fn infeasible_ends() {
        // x^2 + 1 <= 0: the violation is stationary at 0 with y = -1
        let (f, c) = (|x: &[f64]| x[0], |x: &[f64]| vec![x[0] * x[0] + 1.0]);
        let p = Nlp { f: &f, c: &c, xl: &[-INF], xu: &[INF], cl: &[-INF], cu: &[0.0] };
        violation_stationary(&p, &[0.0], &[-1.0], &[0.0], &[1.0], T).unwrap();
        assert!(violation_stationary(&p, &[0.1], &[-1.0], &[0.0], &[1.0], T).is_err());
        assert!(violation_stationary(&p, &[0.0], &[0.0], &[0.0], &[1.0], T).is_err());
        assert!(violation_stationary(&p, &[0.0], &[1.0], &[0.0], &[1.0], T).is_err());
        let p = Nlp { cu: &[2.0], ..p };
        assert!(violation_stationary(&p, &[0.0], &[0.0], &[0.0], &[1.0], T).is_err(), "a feasible point");
    }
    #[test]
    fn second_order() {
        // x0^2 - x1^2 on x1 = 0 (minimum) and on x0 = 0 (maximum)
        let f = |x: &[f64]| x[0] * x[0] - x[1] * x[1];
        let (a, b) = (|x: &[f64]| vec![x[1]], |x: &[f64]| vec![x[0]]);
        let inf = [INF; 2];
        let low = [-INF; 2];
        let p = Nlp { f: &f, c: &a, xl: &low, xu: &inf, cl: &[0.0], cu: &[0.0] };
        assert!((reduced_hessian(&p, &[0.0; 2], &[0.0], &[0.0; 2]) - 2.0).abs() < 1e-6);
        let p = Nlp { c: &b, ..p };
        assert!((reduced_hessian(&p, &[0.0; 2], &[0.0], &[0.0; 2]) + 2.0).abs() < 1e-6);
    }
    #[test]
    fn second_order_in_any_units() {
        // w (x0^2 / 2 + 4 x0 x1 - x1^2) on [0, l]^2: 0 is no minimum. Near it, with both multipliers going to 0, a side's
        // multiplier is a curvature of f times its distance; with a large curvature that looks like an active side.
        // Then w (x0 - x1^2): x1 = 0 is a maximum along the free x1; and w (x0 + x1^2): a minimum.
        for (w, l) in [(1.0, 1.0), (1e4, 1.0), (1e8, 1.0), (1.0, 1e-3), (1e6, 1e-3), (1e-4, 1e2)] {
            let c = |_: &[f64]| vec![];
            let f = |x: &[f64]| w * (0.5 * x[0] * x[0] + 4.0 * x[0] * x[1] - x[1] * x[1]);
            let (xl, xu) = ([0.0; 2], [l; 2]);
            let p = Nlp { f: &f, c: &c, xl: &xl, xu: &xu, cl: &[], cu: &[] };
            let x = [1e-5 * l, 1e-5 * l];
            let z = [w * 5.0 * x[0], w * 2.0 * x[0]];
            assert!(reduced_hessian(&p, &x, &[], &z) < 0.0, "{w} {l}");
            let low = [0.0, -l];
            for (sign, good) in [(-1.0, false), (1.0, true)] {
                let f = |x: &[f64]| w * (x[0] / l + sign * (x[1] / l).powi(2));
                let p = Nlp { f: &f, c: &c, xl: &low, xu: &xu, cl: &[], cu: &[] };
                assert_eq!(reduced_hessian(&p, &[1e-8 * l, 0.0], &[], &[w / l, 0.0]) > 0.0, good, "{w} {l}");
            }
        }
    }
    #[test]
    fn refuses_what_it_once_took() {
        // huge multipliers that cancel: x0 + x1 = 0 twice, (x0 - 5)^2 + (x1 - 1)^2, solution (2, -2)
        let (f, c) = (|x: &[f64]| (x[0] - 5.0).powi(2) + (x[1] - 1.0).powi(2), |x: &[f64]| vec![x[0] + x[1]; 2]);
        let p = Nlp { f: &f, c: &c, xl: &[-INF; 2], xu: &[INF; 2], cl: &[0.0; 2], cu: &[0.0; 2] };
        assert!(kkt(&p, &[0.0, 0.0], &[1e9, -1e9], &[0.0; 2], T).is_err());
        kkt(&p, &[2.0, -2.0], &[-3.0, -3.0], &[0.0; 2], T).unwrap();
        // tiny, zero and NaN weights at a point of x <= 0 that isn't stationary; y or d too short; a NaN constraint
        let (f, c) = (|_: &[f64]| 0.0, |x: &[f64]| vec![x[0]]);
        let p = Nlp { f: &f, c: &c, xl: &[-INF], xu: &[INF], cl: &[-INF], cu: &[0.0] };
        for (y, d) in [(-1e-9, 1e-9), (0.0, 0.0), (-1.0, f64::NAN), (-1.0, 1.0)] {
            assert!(violation_stationary(&p, &[3.0], &[y], &[0.0], &[d], T).is_err(), "{y} {d}");
        }
        let c = |x: &[f64]| vec![x[0] * x[0] + 1.0, x[0] - 7.0];
        let p = Nlp { f: &f, c: &c, xl: &[-INF], xu: &[INF], cl: &[-INF, 0.0], cu: &[0.0, 0.0] };
        assert!(violation_stationary(&p, &[0.0], &[-1.0], &[0.0], &[1.0], T).is_err());
        assert!(violation_stationary(&p, &[0.0], &[-1.0, 1.0], &[0.0], &[1.0], T).is_err());
        let c = |x: &[f64]| vec![x[0] * x[0] + 1.0, f64::NAN];
        let p = Nlp { c: &c, ..p };
        assert!(violation_stationary(&p, &[0.0], &[-1.0, 0.0], &[0.0], &[1.0, 1.0], T).is_err());
        // a Hessian that can't be had: x - x ln(1000 x) at its maximum 1e-3
        let (f, c) = (|x: &[f64]| x[0] - x[0] * (1e3 * x[0]).ln(), |_: &[f64]| vec![]);
        let p = Nlp { f: &f, c: &c, xl: &[-INF], xu: &[INF], cl: &[], cu: &[] };
        assert!(!(reduced_hessian(&p, &[1e-3], &[], &[0.0]) > 0.0));
    }
}
