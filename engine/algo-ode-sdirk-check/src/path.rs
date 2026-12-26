//! A run against a second method: from each y_k, M y' = f is solved over the step by Radau IIA with three stages
//! (order 5; collocation at the zeros of the Radau polynomial, E. Hairer, G. Wanner, Solving ODEs II, IV.5),
//! on ever finer parts until two answers agree, and compared with y_(k+1).

pub type Fun<'a> = dyn FnMut(f64, &[f64], &mut [f64]) + 'a;

#[derive(Clone, Debug, PartialEq)]
pub enum Fault {
    Empty,
    NotFinite,
    /// time number k is out of order, or the ends are not those asked for
    Order(usize),
    /// step k is off by this many tolerances
    Step(usize, f64),
    /// the second method did not settle on step k
    Unsettled(usize),
}

pub struct Task<'a> {
    pub f: &'a mut Fun<'a>,
    /// row-major; None: the unit matrix
    pub mass: Option<Vec<f64>>,
    pub y0: Vec<f64>,
    pub t0: f64,
    pub tf: f64,
    pub rtol: f64,
    pub atol: f64,
}

/// Checks the ends, the order of the times and each step; the largest local error in tolerances
/// (rtol max(|y_k|, |y_(k+1)|) + atol), at most `limit`.
pub fn examine(task: &mut Task, t: &[f64], y: &[f64], limit: f64) -> Result<f64, Fault> {
    let n = task.y0.len();
    if t.is_empty() || n == 0 || y.len() != n * t.len() {
        return Err(Fault::Empty);
    }
    if t.iter().chain(y).any(|x| !x.is_finite()) {
        return Err(Fault::NotFinite);
    }
    if t[0] != task.t0 || y[..n] != task.y0[..] {
        return Err(Fault::Order(0));
    }
    let dir = (task.tf - task.t0).signum();
    if let Some(k) = t.windows(2).position(|w| dir * (w[1] - w[0]) <= 0.0) {
        return Err(Fault::Order(k + 1));
    }
    if t[t.len() - 1] != task.tf {
        return Err(Fault::Order(t.len() - 1));
    }
    let mut worst = 0.0f64;
    for k in 0..t.len() - 1 {
        let (a, b) = (&y[k * n..(k + 1) * n], &y[(k + 1) * n..(k + 2) * n]);
        let w: Vec<f64> = a.iter().zip(b).map(|(a, b)| task.rtol * a.abs().max(b.abs()) + task.atol).collect();
        let off = |u: &[f64], v: &[f64]| u.iter().zip(v).zip(&w).map(|((u, v), w)| (u - v).abs() / w).fold(0.0, f64::max);
        let mut last: Option<Vec<f64>> = None;
        let mut settled = None;
        for parts in [1, 2, 4, 8, 16, 32, 64, 128] {
            let now = radau(task, t[k], t[k + 1], a, parts, &w);
            if let (Some(u), Some(v)) = (&last, &now) {
                if off(u, v) < 0.01 {
                    settled = now;
                    break;
                }
            }
            last = now;
        }
        let Some(u) = settled else { return Err(Fault::Unsettled(k)) };
        let e = off(&u, b);
        if e.is_nan() || e > limit {
            return Err(Fault::Step(k, e));
        }
        worst = worst.max(e);
    }
    Ok(worst)
}

/// A_ij = integral from 0 to c_i of the j-th Lagrange polynomial on c.
fn coefficients() -> ([f64; 3], [[f64; 3]; 3]) {
    let r = 6f64.sqrt();
    let c = [(4.0 - r) / 10.0, (4.0 + r) / 10.0, 1.0];
    let mut a = [[0.0; 3]; 3];
    for j in 0..3 {
        let (p, q) = (c[(j + 1) % 3], c[(j + 2) % 3]);
        let d = (c[j] - p) * (c[j] - q);
        for i in 0..3 {
            let x = c[i];
            a[i][j] = (x * x * x / 3.0 - (p + q) * x * x / 2.0 + p * q * x) / d;
        }
    }
    (c, a)
}

fn radau(task: &mut Task, from: f64, to: f64, y: &[f64], parts: usize, w: &[f64]) -> Option<Vec<f64>> {
    let n = y.len();
    let (c, a) = coefficients();
    let mut y = y.to_vec();
    let (mut g, mut u, mut v) = (vec![0.0; 3 * n], vec![0.0; n], vec![0.0; n]);
    for p in 0..parts {
        let t = from + (to - from) * p as f64 / parts as f64;
        let h = (to - from) / parts as f64;
        let mut z = vec![0.0; 3 * n];
        let mut good = false;
        for _ in 0..30 {
            // residual M z_i - h sum a_ij f_j and its derivative, by central differences
            let mut m = vec![0.0; 9 * n * n];
            let mut rhs = vec![0.0; 3 * n];
            for j in 0..3 {
                let tj = t + c[j] * h;
                for i in 0..n {
                    u[i] = y[i] + z[j * n + i];
                }
                (task.f)(tj, &u, &mut g[j * n..(j + 1) * n]);
                for l in 0..n {
                    let keep = u[l];
                    let d = (1e-6 * keep.abs()).max(1e-3 * w[l]);
                    u[l] = keep + d;
                    let up = u[l];
                    (task.f)(tj, &u, &mut v);
                    let plus = v.clone();
                    u[l] = keep - d;
                    let width = up - u[l];
                    (task.f)(tj, &u, &mut v);
                    u[l] = keep;
                    for i in 0..n {
                        let s = (plus[i] - v[i]) / width;
                        for (k, row) in a.iter().enumerate() {
                            m[(k * n + i) * 3 * n + j * n + l] = -h * row[j] * s;
                        }
                    }
                }
            }
            for k in 0..3 {
                for i in 0..n {
                    let mut r = (0..3).map(|j| h * a[k][j] * g[j * n + i]).sum::<f64>();
                    for l in 0..n {
                        let e = match &task.mass {
                            Some(m) => m[i * n + l],
                            None => f64::from(u8::from(i == l)),
                        };
                        r -= e * z[k * n + l];
                        m[(k * n + i) * 3 * n + k * n + l] += e;
                    }
                    rhs[k * n + i] = r;
                }
            }
            gauss_jordan(&mut m, &mut rhs)?;
            let mut size = 0.0f64;
            for (i, (z, d)) in z.iter_mut().zip(&rhs).enumerate() {
                *z += d;
                size = size.max((d / w[i % n]).abs());
            }
            if !size.is_finite() {
                return None;
            }
            if size < 1e-4 {
                good = true;
                break;
            }
        }
        if !good {
            return None;
        }
        for i in 0..n {
            y[i] += z[2 * n + i];
        }
    }
    Some(y)
}

fn gauss_jordan(m: &mut [f64], b: &mut [f64]) -> Option<()> {
    let n = b.len();
    for i in 0..n {
        let big = m[i * n..(i + 1) * n].iter().fold(0.0f64, |x, y| x.max(y.abs()));
        if !(big > 0.0 && big.is_finite()) {
            return None;
        }
        m[i * n..(i + 1) * n].iter_mut().for_each(|x| *x /= big);
        b[i] /= big;
    }
    for k in 0..n {
        let p = (k..n).max_by(|i, j| m[i * n + k].abs().total_cmp(&m[j * n + k].abs()))?;
        if m[p * n + k] == 0.0 || !m[p * n + k].is_finite() {
            return None;
        }
        for l in 0..n {
            m.swap(k * n + l, p * n + l);
        }
        b.swap(k, p);
        for i in 0..n {
            if i != k {
                let q = m[i * n + k] / m[k * n + k];
                if q != 0.0 {
                    for l in k..n {
                        m[i * n + l] -= q * m[k * n + l];
                    }
                    b[i] -= q * b[k];
                }
            }
        }
    }
    for k in 0..n {
        b[k] /= m[k * n + k];
    }
    Some(())
}
