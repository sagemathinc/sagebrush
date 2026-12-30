//! Independent checks. [`trajectory`]: a list of steps is recomputed from the definition of the method, by
//! divided differences and polynomials in powers of (t - t_n)/h; it doesn't bound the global error. [`exact`]: the coefficients
//! of a step on a mesh of integers, integrated exactly. [`rules::replay`]: the choice of order and step.

pub mod rules;

pub type F<'a> = dyn FnMut(f64, &[f64]) -> Vec<f64> + 'a;

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Norm {
    /// max |e_i| / max(rtol |y_i|, atol_i)
    Max,
    /// 2-norm of e_i / max(rtol |y|_2, atol_i)
    Whole,
    /// root mean square of e_i / (rtol |y_i| + atol_i)
    Rms,
}

/// What is to be shown.
pub struct Claim<'a> {
    pub start: (f64, &'a [f64]),
    pub end: f64,
    /// the start and the end of every step
    pub t: &'a [f64],
    pub y: &'a [Vec<f64>],
    /// orders[i]: the order k of the predictor of the step from t[i] to t[i + 1]
    pub orders: &'a [usize],
    pub rtol: f64,
    pub atol: &'a [f64],
    pub norm: Norm,
}

#[derive(Debug, PartialEq)]
pub enum Refusal {
    /// lengths that don't fit
    Shape,
    Start,
    End,
    /// times not strictly in order
    Times(usize),
    /// an order outside 1..=12 or with too few points before it
    Order(usize),
    NotFinite(usize),
    /// y isn't what the formula gives; the distance in tolerances
    Value(usize, f64),
    /// the error test, recomputed, isn't passed
    ErrorTest(usize, f64),
}

#[derive(Debug, PartialEq)]
pub struct Found {
    /// largest distance of an output from the formula, in tolerances
    pub value: f64,
    /// largest recomputed error estimate, in tolerances
    pub error: f64,
    /// the recomputed error estimate of each step
    pub errors: Vec<f64>,
}

/// The tolerance of unknown l for a step that starts at y.
fn tolerance(c: &Claim, y: &[f64], l: usize) -> f64 {
    match c.norm {
        Norm::Max => (c.rtol * y[l].abs()).max(c.atol[l]),
        Norm::Whole => (c.rtol * y.iter().map(|x| x * x).sum::<f64>().sqrt()).max(c.atol[l]),
        Norm::Rms => c.rtol * y[l].abs() + c.atol[l],
    }
}

/// Integral over [0, 1] of the interpolant through (u, v), and its value at 1.
fn integral(u: &[f64], v: &[f64]) -> (f64, f64) {
    let m = u.len();
    let mut d = v.to_vec();
    for j in 1..m {
        for i in (j..m).rev() {
            d[i] = (d[i] - d[i - 1]) / (u[i] - u[i - j]);
        }
    }
    // product = prod (x - u_j) in powers of x
    let mut product = vec![1.0];
    let (mut area, mut end) = (0.0, 0.0);
    for i in 0..m {
        area += d[i] * product.iter().enumerate().map(|(q, a)| a / (q + 1) as f64).sum::<f64>();
        end += d[i] * product.iter().sum::<f64>();
        let mut next = vec![0.0; product.len() + 1];
        for (q, a) in product.iter().enumerate() {
            next[q + 1] += a;
            next[q] -= u[i] * a;
        }
        product = next;
    }
    (area, end)
}

/// Shows that `y` starts at the given start, ends at the given end, that every y follows from those before it by the predictor and
/// corrector of its order, and that every step passes the error test.
pub fn trajectory(f: &mut F, c: &Claim) -> Result<Found, Refusal> {
    let (n, m) = (c.atol.len(), c.t.len());
    if n == 0 || m < 2 || c.y.len() != m || c.orders.len() != m - 1 || c.y.iter().any(|y| y.len() != n) || c.start.1.len() != n {
        return Err(Refusal::Shape);
    }
    if c.t[0] != c.start.0 || c.y[0].iter().zip(c.start.1).any(|(a, b)| a.to_bits() != b.to_bits()) {
        return Err(Refusal::Start);
    }
    if c.t[m - 1] != c.end {
        return Err(Refusal::End);
    }
    let up = c.end > c.start.0;
    let mut values: Vec<Vec<f64>> = vec![f(c.t[0], &c.y[0])];
    let mut found = Found { value: 0.0, error: 0.0, errors: vec![] };
    for s in 1..m {
        let (before, now, k) = (c.t[s - 1], c.t[s], c.orders[s - 1]);
        if !(if up { now > before } else { now < before }) {
            return Err(Refusal::Times(s));
        }
        if !(1..=12).contains(&k) || k > s {
            return Err(Refusal::Order(s));
        }
        let h = now - before;
        let u: Vec<f64> = (1..=k).map(|j| (c.t[s - j] - before) / h).collect();
        let mut p = vec![0.0; n];
        for l in 0..n {
            let v: Vec<f64> = (1..=k).map(|j| values[s - j][l]).collect();
            p[l] = c.y[s - 1][l] + h * integral(&u, &v).0;
        }
        let fp = f(now, &p);
        let (mut worst, mut top, mut sum) = (0.0f64, 0.0f64, 0.0);
        for l in 0..n {
            let mut w = vec![1.0];
            w.extend(&u);
            let mut v = vec![fp[l]];
            v.extend((1..=k).map(|j| values[s - j][l]));
            let high = h * integral(&w, &v).0;
            let low = h * integral(&w[..k], &v[..k]).0;
            let y = c.y[s - 1][l];
            let tol = tolerance(c, &c.y[s - 1], l);
            // (what rounding can do here: a few units of y and of the terms)
            let size = v.iter().fold(0.0f64, |a, b| a.max(b.abs())) * h.abs();
            let slack = f64::EPSILON * (4.0 * y.abs() + 2f64.powi(k as i32) * size);
            let off = (y + high - c.y[s][l]).abs();
            let e = (high - low).abs();
            if !off.is_finite() || !e.is_finite() {
                return Err(Refusal::NotFinite(s));
            }
            let off = (off - slack).max(0.0);
            let e = (e - slack).max(0.0);
            let over = |x: f64| if x == 0.0 { 0.0 } else { x / tol };
            worst = worst.max(over(off));
            top = top.max(over(e));
            sum += over(e) * over(e);
        }
        if !(worst <= 1e-3) {
            return Err(Refusal::Value(s, worst));
        }
        let e = match c.norm {
            Norm::Max => top,
            Norm::Whole => f64::sqrt(sum),
            Norm::Rms => (sum / n as f64).sqrt(),
        };
        if !(e <= 1.001) {
            return Err(Refusal::ErrorTest(s, e));
        }
        found.value = found.value.max(worst);
        found.error = found.error.max(e);
        found.errors.push(e);
        values.push(f(now, &c.y[s]));
    }
    Ok(found)
}

pub mod exact {
    /// lcm(1, ..., 14)
    const L: i128 = 360360;

    /// Coefficients of prod (x + a_j), lowest first.
    fn expand(a: &[i128]) -> Vec<i128> {
        let mut p = vec![1];
        for &a in a {
            let mut q = vec![0; p.len() + 1];
            for (i, &c) in p.iter().enumerate() {
                q[i + 1] += c;
                q[i] += a * c;
            }
            p = q;
        }
        p
    }

    /// (g_i, g_i - g_(i+1), beta_i, sigma_i), i from 1, for a step of size steps[0] after steps of sizes steps[1], steps[2], ...:
    /// whole numbers from 1 to 30, at least i + 1 of them, i <= 13. Each is one quotient of whole numbers below 2^127, rounded at the end.
    pub fn coefficients(steps: &[i128], i: usize) -> (f64, f64, f64, f64) {
        let h = steps[0];
        // back[j] = t_n - t_(n-j); ahead[j] = t_(n+1) - t_(n+1-j)
        let back: Vec<i128> = (0..=i).map(|j| steps[1..=j].iter().sum()).collect();
        let ahead: Vec<i128> = (0..=i).map(|j| steps[..j].iter().sum()).collect();
        // int_0^1 prod_{j=1..m} (s h + back[j-1]) ds and prod ahead[1..=m]
        let area = |m: usize| {
            let mut hp = 1;
            expand(&back[..m]).iter().enumerate().fold(0, |sum, (q, c)| {
                let term = c * hp * (L / (q as i128 + 1));
                hp *= h;
                sum + term
            })
        };
        let below = |m: usize| ahead[1..=m].iter().product::<i128>();
        let g = area(i - 1) as f64 / (L * below(i - 1)) as f64;
        // over the common denominator L below(i)
        let gap = (area(i - 1) * ahead[i] - area(i)) as f64 / (L * below(i)) as f64;
        let beta = below(i - 1) as f64 / back[1..i].iter().product::<i128>() as f64;
        let mut top = 1;
        for q in 1..i as i128 {
            top *= q * h;
        }
        (g, gap, beta, top as f64 / below(i - 1) as f64)
    }

    /// |int_{-1}^0 s (s + 1) ... (s + i - 1) / i! ds|, i <= 13
    pub fn moulton(i: usize) -> f64 {
        let p = expand(&(0..i as i128).collect::<Vec<_>>());
        let area: i128 = p.iter().enumerate().map(|(q, c)| if q % 2 == 0 { c * (L / (q as i128 + 1)) } else { -c * (L / (q as i128 + 1)) }).sum();
        area.abs() as f64 / (L * (1..=i as i128).product::<i128>()) as f64
    }
}
