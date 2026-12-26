//! An independent certificate: is this C1 piecewise cubic a solution of the problem up to the stated residual?
//! It evaluates the cubic in the Bernstein basis and integrates the residual with Gauss-Legendre points.

/// What is to be certified. `f(x, y, region, out)` is the complete right-hand side, singular term included
/// (its limit at x = a), with the parameters already put in.
pub struct Claim<'a> {
    pub x: &'a [f64],
    /// n values per node.
    pub y: &'a [f64],
    pub yp: &'a [f64],
    pub n: usize,
    /// The boundary residuals at the claimed solution: n per region, and one per unknown parameter.
    /// The CALLER computes them from `y` and p; the certificate is worth nothing if they belong to other values.
    pub g: &'a [f64],
    /// Number of unknown parameters.
    pub k: usize,
    pub rtol: f64,
    pub bc_tol: f64,
    /// Some(atol/rtol by component): weight max(|f|, that), integral not divided by h. None: 1 + |f|, mean.
    pub floor: Option<&'a [f64]>,
}

#[derive(Debug, Clone, PartialEq)]
pub enum Refused {
    Shape,
    Mesh,
    NonFinite,
    /// yp is not f(x, y) at this node.
    Slope(usize),
    Boundary(usize),
    /// Interval and its scaled residual.
    Residual(usize, f64),
}

/// Points and weights of the m-point Gauss-Legendre rule on [0, 1], after Golub and Welsch (Math. Comp. 23, 1969):
/// the points are the eigenvalues of the symmetric tridiagonal matrix with zero diagonal and b_j = j/sqrt(4 j^2 - 1)
/// beside it, and a weight is 1/(sum of the squared orthonormal polynomials there). The eigenvalues are found by
/// bisection on the number of negative pivots of T - x I (Sylvester's law of inertia).
pub fn gauss(m: usize) -> Vec<(f64, f64)> {
    let b2: Vec<f64> = (1..m).map(|j| (j * j) as f64 / (4 * j * j - 1) as f64).collect();
    let below = |x: f64| {
        let mut pivot = -x;
        let mut count = usize::from(pivot < 0.0);
        for b in &b2 {
            pivot = -x - b / if pivot == 0.0 { 1e-300 } else { pivot };
            count += usize::from(pivot < 0.0);
        }
        count
    };
    (0..m)
        .map(|i| {
            let (mut lo, mut hi) = (-1.0, 1.0);
            for _ in 0..70 {
                let x = 0.5 * (lo + hi);
                if below(x) > i { hi = x } else { lo = x }
            }
            let x: f64 = 0.5 * (lo + hi);
            // x q_j = b_j q_{j-1} + b_{j+1} q_{j+1}, with q_0 = 1 for the mean over the interval
            let (mut old, mut q, mut sum, mut b_old) = (0.0, 1.0, 1.0, 0.0);
            for b in &b2 {
                let next = (x * q - b_old * old) / b.sqrt();
                (old, q, b_old) = (q, next, b.sqrt());
                sum += q * q;
            }
            (0.5 * (1.0 + x), 1.0 / sum)
        })
        .collect()
}

/// For every interval: the larger of the 20-point integral of the squared scaled residual and 16/45 (the weight of the
/// midpoint in the 5-point Lobatto rule) times its square at the exact middle.
/// `slack`: how far that value may exceed rtol (the solver's own 5-point rule is less exact).
/// Returns the largest scaled residual.
pub fn certify(c: &Claim<'_>, slack: f64, mut f: impl FnMut(f64, &[f64], usize, &mut [f64])) -> Result<f64, Refused> {
    let (n, m) = (c.n, c.x.len());
    if n == 0 || m < 2 || c.y.len() != n * m || c.yp.len() != n * m || c.floor.is_some_and(|t| t.len() != n) {
        return Err(Refused::Shape);
    }
    if c.x.iter().chain(c.y).chain(c.yp).chain(c.g).any(|t| !t.is_finite()) {
        return Err(Refused::NonFinite);
    }
    let regions = 1 + c.x.windows(2).filter(|w| w[0] == w[1]).count();
    if c.g.len() != n * regions + c.k {
        return Err(Refused::Shape);
    }
    if let Some(i) = c.g.iter().position(|t| !(t.abs() <= c.bc_tol)) {
        return Err(Refused::Boundary(i));
    }
    let up = c.x[m - 1] > c.x[0];
    if c.x.windows(2).any(|w| w[0] != w[1] && (w[1] > w[0]) != up) {
        return Err(Refused::Mesh);
    }
    let rule = gauss(20);
    let (mut region, mut worst, mut last_was_cut) = (0, 0.0f64, true);
    let mut out = vec![0.0; n];
    let slope = |i: usize, region: usize, out: &mut [f64], f: &mut dyn FnMut(f64, &[f64], usize, &mut [f64])| {
        f(c.x[i], &c.y[i * n..(i + 1) * n], region, out);
        out.iter().zip(&c.yp[i * n..(i + 1) * n]).all(|(a, b)| (a - b).abs() <= 1e-12 * (1.0 + a.abs()))
    };
    for i in 0..m - 1 {
        let h = c.x[i + 1] - c.x[i];
        if h == 0.0 {
            if last_was_cut || i + 2 == m {
                return Err(Refused::Mesh);
            }
            region += 1;
            last_was_cut = true;
            continue;
        }
        last_was_cut = false;
        for j in [i, i + 1] {
            if !slope(j, region, &mut out, &mut f) {
                return Err(Refused::Slope(j));
            }
        }
        let mut total = 0.0;
        for &(t, w) in &rule {
            // the cubic at the rounded point, where f is evaluated
            let at = c.x[i] + t * h;
            let t = (at - c.x[i]) / h;
            let u = 1.0 - t;
            let (mut y, mut d) = (vec![0.0; n], vec![0.0; n]);
            for q in 0..n {
                let (a, z) = (c.y[i * n + q], c.y[(i + 1) * n + q]);
                let (b1, b2) = (a + h / 3.0 * c.yp[i * n + q], z - h / 3.0 * c.yp[(i + 1) * n + q]);
                y[q] = u * u * u * a + 3.0 * u * u * t * b1 + 3.0 * u * t * t * b2 + t * t * t * z;
                d[q] = 3.0 / h * (u * u * (b1 - a) + 2.0 * u * t * (b2 - b1) + t * t * (z - b2));
            }
            f(at, &y, region, &mut out);
            for q in 0..n {
                let size = c.floor.map_or(1.0 + out[q].abs(), |fl| out[q].abs().max(fl[q]));
                total += w * ((d[q] - out[q]) / size).powi(2);
            }
        }
        // The midpoint once more, with the slope of the cubic at its exact middle. On an interval of one rounding unit
        // all points above fall on the ends, where any step from y_i to y_{i+1} goes unseen.
        let (mut y, mut d) = (vec![0.0; n], vec![0.0; n]);
        for q in 0..n {
            let (a, z, p, s) = (c.y[i * n + q], c.y[(i + 1) * n + q], c.yp[i * n + q], c.yp[(i + 1) * n + q]);
            y[q] = 0.5 * (a + z) - 0.125 * h * (s - p);
            d[q] = 1.5 * (z - a) / h - 0.25 * (p + s);
        }
        f(c.x[i] + 0.5 * h, &y, region, &mut out);
        let mut middle = 0.0;
        for q in 0..n {
            let size = c.floor.map_or(1.0 + out[q].abs(), |fl| out[q].abs().max(fl[q]));
            middle += 16.0 / 45.0 * ((d[q] - out[q]) / size).powi(2);
        }
        // a NaN in either sum must refuse; f64::max would drop it
        let total = if total >= middle { total } else { middle + 0.0 * total };
        let r = if c.floor.is_some() { (total * h.abs()).sqrt() } else { total.sqrt() };
        if !(r <= slack * c.rtol) {
            return Err(Refused::Residual(i, r));
        }
        worst = worst.max(r);
    }
    Ok(worst)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn gauss_is_exact_to_degree_39() {
        let r = gauss(20);
        for d in 0..40 {
            let s: f64 = r.iter().map(|(t, w)| w * t.powi(d)).sum();
            assert!((s - 1.0 / (d as f64 + 1.0)).abs() < 1e-14, "{d} {s}");
        }
    }

    /// y = (cosh x, sinh x) at 41 nodes on [0, 1].
    fn cosh() -> (Vec<f64>, Vec<f64>, Vec<f64>) {
        let x: Vec<f64> = (0..41).map(|i| i as f64 / 40.0).collect();
        let y = x.iter().flat_map(|t| [t.cosh(), t.sinh()]).collect();
        let yp = x.iter().flat_map(|t| [t.sinh(), t.cosh()]).collect();
        (x, y, yp)
    }
    fn run(x: &[f64], y: &[f64], yp: &[f64], g: &[f64], floor: Option<&[f64]>) -> Result<f64, Refused> {
        certify(&Claim { x, y, yp, n: 2, g, k: 0, rtol: 1e-5, bc_tol: 1e-5, floor }, 1.1, |_, y, _, f| {
            f[0] = y[1];
            f[1] = y[0];
        })
    }

    #[test]
    fn accepts_the_true_solution_and_refuses_broken_ones() {
        let (x, y, yp) = cosh();
        let g = [0.0, 0.0];
        for floor in [None, Some(&[1e-3, 1e-3][..])] {
            assert!(run(&x, &y, &yp, &g, floor).is_ok());
            // one node moved, slopes left alone
            let mut y1 = y.clone();
            y1[40] += 1e-3;
            assert!(matches!(run(&x, &y1, &yp, &g, floor), Err(Refused::Slope(20))));
            // one node moved, slopes made consistent
            let mut yp1 = yp.clone();
            yp1[41] += 1e-3;
            assert!(matches!(run(&x, &y1, &yp1, &g, floor), Err(Refused::Residual(..))));
            assert_eq!(run(&x, &y, &yp, &[0.0, 1e-3], floor), Err(Refused::Boundary(1)));
            let mut x1 = x.clone();
            x1.swap(3, 4);
            assert_eq!(run(&x1, &y, &yp, &g, floor), Err(Refused::Mesh));
            let mut y2 = y.clone();
            y2[5] = f64::NAN;
            assert_eq!(run(&x, &y2, &yp, &g, floor), Err(Refused::NonFinite));
            // a mesh too coarse for the tolerance
            let pick = |v: &[f64], n: usize| v.chunks(n).step_by(20).flatten().copied().collect::<Vec<_>>();
            assert!(matches!(run(&pick(&x, 1), &pick(&y, 2), &pick(&yp, 2), &g, floor), Err(Refused::Residual(..))));
        }
        assert_eq!(run(&x, &y[2..], &yp, &g, None), Err(Refused::Shape));
        assert_eq!(run(&x, &y, &yp, &[], None), Err(Refused::Shape));
    }
}
