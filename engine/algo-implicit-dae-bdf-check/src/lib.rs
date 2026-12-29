//! Independent checks. `trajectory`: a list of steps really comes from the start by the
//! method, with the error test passed. `ratio`: F at one point (t, y, y') against the
//! change that errors of one tolerance in y would make; alone it doesn't show that y solves the problem. `rational`: the
//! coefficients of a step from their definitions, in exact arithmetic.

type F<'a> = dyn FnMut(f64, &[f64], &[f64]) -> Vec<f64> + 'a;

#[derive(Debug, PartialEq)]
pub enum Refusal {
    Shape,
    Order(usize),
    /// F, an output or a derivative of F beside the output is not finite
    NotFinite(usize),
    /// no outputs; the first isn't the given start; the last isn't at the given end
    Empty,
    Start,
    End,
    /// size or order of a step contradicts the times
    Step(usize),
    /// y' isn't the BDF formula; in units of a (rtol |y| + atol)
    Slope(usize, f64),
    /// c |y - P(t)|
    ErrorTest(usize, f64),
    /// output, |F_i| / s_i
    Residual(usize, f64),
}

/// One output: the step size and order of the step that contains it.
pub struct Point<'a> {
    pub t: f64,
    pub y: &'a [f64],
    pub yp: &'a [f64],
    pub h: f64,
    pub order: usize,
}

/// max over i of |F_i| / sum_j (|F_y ij| + a |F_y' ij|) (rtol |y_j| + atol_j), a = (1 + ... + 1/k) / |h|.
pub fn ratio(f: &mut F, p: &Point, rtol: f64, atol: &[f64]) -> Option<f64> {
    let n = p.y.len();
    let r = f(p.t, p.y, p.yp);
    if r.len() != n || r.iter().chain(p.y).chain(p.yp).any(|x| !x.is_finite()) {
        return None;
    }
    let a: f64 = (1..=p.order).map(|i| 1.0 / i as f64).sum::<f64>() / p.h.abs();
    let mut s = vec![0.0; n];
    for j in 0..n {
        for (in_y, v, factor) in [(true, p.y[j], 1.0), (false, p.yp[j], a)] {
            let d = 2f64.powi(-15) * v.abs().max(if in_y { (atol[j] / rtol).min(1.0) } else { 1.0 });
            let mut at = |e: f64| {
                let (mut y, mut z) = (p.y.to_vec(), p.yp.to_vec());
                if in_y { y[j] += e } else { z[j] += e }
                f(p.t, &y, &z)
            };
            let (u, l) = (at(d), at(-d));
            for i in 0..n {
                s[i] += ((u[i] - l[i]) / (2.0 * d)).abs() * factor * (rtol * p.y[j].abs() + atol[j]);
            }
        }
    }
    // (a scale that isn't a number tests nothing: refused, never skipped)
    if s.iter().any(|x| !x.is_finite()) {
        return None;
    }
    let mut worst = 0.0;
    for i in 0..n {
        let q = if r[i] == 0.0 { 0.0 } else { r[i].abs() / s[i] };
        if !(q <= worst) {
            worst = q;
        }
        if q.is_nan() {
            return None;
        }
    }
    Some(worst)
}

#[derive(Clone, Copy, PartialEq)]
pub enum Norm {
    Rms,
    Max,
}

/// What is to be shown: outputs at every step, the start first.
pub struct Claim<'a> {
    pub start: (f64, &'a [f64], &'a [f64]),
    pub end: f64,
    /// the start (h and order are not used), then the end of each step
    pub points: &'a [Point<'a>],
    pub rtol: f64,
    pub atol: &'a [f64],
    pub norm: Norm,
    /// largest residual ratio accepted
    pub limit: f64,
}

#[derive(Debug, PartialEq)]
pub struct Found {
    /// largest residual ratio, largest c |y - P(t)|, largest error of y' in units of a (rtol |y| + atol)
    pub residual: f64,
    pub error_test: f64,
    pub slope: f64,
}

/// Lagrange interpolation through (x, v): value and derivative at t.
fn interpolate(x: &[f64], v: &[f64], t: f64) -> (f64, f64) {
    // (Neville's scheme with its derivative)
    // If p interpolates at x_i .. x_(i+m-1) and q at x_(i+1) .. x_(i+m), then
    // ((t - x_(i+m)) p + (x_i - t) q) / (x_i - x_(i+m)) has the right value at both ends, and at
    // the nodes between, where p = q; the degree is m, so it is the interpolant.
    let (mut p, mut d) = (v.to_vec(), vec![0.0; v.len()]);
    for m in 1..x.len() {
        for i in 0..x.len() - m {
            let w = x[i] - x[i + m];
            let (a, b) = (t - x[i + m], x[i] - t);
            d[i] = (p[i] + a * d[i] - p[i + 1] + b * d[i + 1]) / w;
            p[i] = (a * p[i] + b * p[i + 1]) / w;
        }
    }
    (p[0], d[0])
}

/// Shows that the outputs are those of the method from the given start to the given end:
/// 1. the first is (t0, y0, y0') to the bit, times are in order, the last is `end`;
/// 2. y' at each step is the BDF formula of its order through y there and the values before it, which
///    ties each output to its predecessors;
/// 3. F is small there (ratio <= limit); 4. the error test c |y - P(t)| <= 1 holds.
/// It doesn't bound the global error: something between two steps can have been missed.
pub fn trajectory(f: &mut F, c: &Claim) -> Result<Found, Refusal> {
    let n = c.atol.len();
    let (Some(first), Some(last)) = (c.points.first(), c.points.last()) else { return Err(Refusal::Empty) };
    let same = |a: &[f64], b: &[f64]| a.len() == b.len() && a.iter().zip(b).all(|(x, y)| x.to_bits() == y.to_bits());
    if c.points.iter().any(|p| p.y.len() != n || p.yp.len() != n) || n == 0 {
        return Err(Refusal::Shape);
    }
    if first.t != c.start.0 || !same(first.y, c.start.1) || !same(first.yp, c.start.2) {
        return Err(Refusal::Start);
    }
    if last.t != c.end || c.points.len() < 2 {
        return Err(Refusal::End);
    }
    let dir = (c.end - first.t).signum();
    let mut found = Found { residual: 0.0, error_test: 0.0, slope: 0.0 };
    for (k, p) in c.points.iter().enumerate().skip(1) {
        let before = c.points[k - 1].t;
        if !(dir * (p.t - before) > 0.0) {
            return Err(Refusal::Order(k));
        }
        let h = p.t - before;
        let q = p.order;
        if !(1..=5).contains(&q) || q > k || (p.h - h).abs() > 1e-6 * h.abs() {
            return Err(Refusal::Step(k));
        }
        // the q + 1 points before; at the start y0 and y0' stand for one more, a step back
        let back = c.points[1].t - first.t;
        let x: Vec<f64> = (1..=q + 1).map(|i| if i <= k { c.points[k - i].t } else { first.t - back }).collect();
        let lead: f64 = (1..=q).map(|i| 1.0 / i as f64).sum();
        let a = lead / h;
        let s = h / (p.t - x[q]);
        let b: f64 = x[..q].iter().map(|x| h / (p.t - x)).sum();
        let err = s.max((s - lead + b).abs());
        let (mut big, mut sum) = (0.0f64, 0.0);
        for j in 0..n {
            let v: Vec<f64> = (1..=q + 1).map(|i| if i <= k { c.points[k - i].y[j] } else { first.y[j] - back * first.yp[j] }).collect();
            let (at, slope) = interpolate(&x, &v, p.t);
            let w = c.rtol * c.points[k - 1].y[j].abs() + c.atol[j];
            let e = (p.y[j] - at) / w;
            if e.is_nan() {
                return Err(Refusal::NotFinite(k));
            }
            big = big.max(e.abs());
            sum += e * e;
            let off = (p.yp[j] - slope - a * (p.y[j] - at)).abs() / (a.abs() * w);
            // (1e-3: the rounding of the interpolation, far below a tolerance)
            if !(off <= 1e-3) {
                return Err(Refusal::Slope(k, off));
            }
            found.slope = found.slope.max(off);
        }
        let e = err * if c.norm == Norm::Max { big } else { (sum / n as f64).sqrt() };
        if !(e <= 1.001) {
            return Err(Refusal::ErrorTest(k, e));
        }
        found.error_test = found.error_test.max(e);
        let r = ratio(f, p, c.rtol, c.atol).ok_or(Refusal::NotFinite(k))?;
        if !(r <= c.limit) {
            return Err(Refusal::Residual(k, r));
        }
        found.residual = found.residual.max(r);
    }
    Ok(found)
}

pub mod rational {
    #[derive(Clone, Copy, Debug, PartialEq)]
    pub struct Q(pub i128, pub i128);
    fn gcd(a: i128, b: i128) -> i128 {
        if b == 0 { a.abs().max(1) } else { gcd(b, a % b) }
    }
    impl Q {
        pub fn new(a: i128, b: i128) -> Q {
            let g = gcd(a, b) * b.signum();
            Q(a / g, b / g)
        }
        pub fn int(a: i64) -> Q {
            Q(a as i128, 1)
        }
        pub fn add(self, o: Q) -> Q {
            let g = gcd(self.1, o.1);
            Q::new(self.0 * (o.1 / g) + o.0 * (self.1 / g), self.1 / g * o.1)
        }
        pub fn neg(self) -> Q {
            Q(-self.0, self.1)
        }
        pub fn sub(self, o: Q) -> Q {
            self.add(o.neg())
        }
        pub fn mul(self, o: Q) -> Q {
            let (g, h) = (gcd(self.0, o.1), gcd(o.0, self.1));
            Q::new((self.0 / g) * (o.0 / h), (self.1 / h) * (o.1 / g))
        }
        pub fn inv(self) -> Q {
            Q::new(self.1, self.0)
        }
        pub fn div(self, o: Q) -> Q {
            self.mul(o.inv())
        }
        pub fn abs(self) -> Q {
            Q(self.0.abs(), self.1)
        }
        pub fn f(self) -> f64 {
            self.0 as f64 / self.1 as f64
        }
        pub fn max(self, o: Q) -> Q {
            if self.sub(o).0 >= 0 { self } else { o }
        }
    }

    /// Value and derivative at x of the Lagrange polynomial that is 1 at xs[m], 0 at the others.
    pub fn lagrange(xs: &[Q], m: usize, x: Q) -> (Q, Q) {
        let (mut v, mut d) = (Q(1, 1), Q(0, 1));
        for (i, &xi) in xs.iter().enumerate() {
            if i != m {
                let w = xs[m].sub(xi).inv();
                d = d.mul(x.sub(xi)).mul(w).add(v.mul(w));
                v = v.mul(x.sub(xi)).mul(w);
            }
        }
        (v, d)
    }

    /// phi_i, i = 1..=k+1, of data that is 1 at hist[m] and 0 elsewhere: the
    /// divided difference over hist[0..i] times prod_{j<i} (hist[0] - hist[j]).
    pub fn phi(hist: &[Q], k: usize, m: usize) -> Vec<Q> {
        (1..=k + 1)
            .map(|i| {
                if m >= i {
                    return Q(0, 1);
                }
                let mut v = Q(1, 1);
                for j in 0..i {
                    if j != m {
                        v = v.div(hist[m].sub(hist[j]));
                    }
                }
                (1..i).fold(v, |v, j| v.mul(hist[0].sub(hist[j])))
            })
            .collect()
    }

    /// (a, c): a = d/dt at `now` of the polynomial of degree k that is 1 at now
    /// and 0 at now - i h, i = 1..=k; c = max(s, |s + A - B|).
    pub fn leading(now: Q, hist: &[Q], k: usize) -> (Q, Q) {
        let h = now.sub(hist[0]);
        let nodes: Vec<Q> = (0..=k).map(|i| now.sub(h.mul(Q::int(i as i64)))).collect();
        let a = lagrange(&nodes, 0, now).1;
        let s = h.div(now.sub(hist[k]));
        let big_a = (1..=k).fold(Q(0, 1), |x, i| x.sub(Q::new(1, i as i128)));
        let big_b = (1..=k).fold(Q(0, 1), |x, i| x.sub(h.div(now.sub(hist[i - 1]))));
        (a, s.max(s.add(big_a).sub(big_b).abs()))
    }
}
