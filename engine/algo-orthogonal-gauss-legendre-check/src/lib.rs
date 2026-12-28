//! Checks Gauss-Legendre rules without using anything of the pack's src/.
//!
//! Every node and weight is computed a second time (`second`): the zero number k of P_n by Newton's method from a guess in
//! closed form, with P_n from
//! - n <= 100: the three-term recurrence, in double-double;
//! - n > 100, k <= 8 from the nearer end: the finite series in u = (x - 1)/2 at x = 1, in double-double
//!   (Johansson and Mezzarobba 2018, (27), (28));
//! - all others: Stieltjes' series ((17), (18), (20) there; its error is below twice the first term left out, (19)).
//!
//! Sums over a whole rule (`moments`, `waves`) come on top. sin, cos and asin are those of the platform.

/// Largest |x - second x| accepted.
pub const X: f64 = 4.0e-16;
/// Largest relative differences accepted for weights, and for angles and gaps.
pub const W: f64 = 3.0e-15;
pub const T: f64 = 1.0e-15;

#[derive(Clone, Debug, PartialEq)]
pub enum Refusal {
    /// no nodes, slices of different lengths, or numbers k outside 1..=n
    Shape,
    /// node k isn't above node k - 1 (equal is accepted from n = 2 * 10^8 on)
    Order(u64),
    /// nodes or weights k and n + 1 - k don't match bit for bit
    Symmetry(u64),
    /// node k and its distance from the second value
    Node(u64, f64),
    /// weight, angle, gap k and the relative distance from the second value
    Weight(u64, f64),
    Angle(u64, f64),
    Gap(u64, f64),
    /// sum of w x^m, the error
    Moment(u32, f64),
    /// sum of w cos(a x) for this a, the error
    Wave(f64, f64),
}

/// Largest differences seen, in the units of the constants above.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Seen {
    pub x: f64,
    pub weight: f64,
    pub angle: f64,
    pub gap: f64,
    pub moment: f64,
    pub wave: f64,
}

/// An unevaluated sum of two numbers.
#[derive(Clone, Copy)]
struct Two(f64, f64);

fn sum(a: f64, b: f64) -> Two {
    let s = a + b;
    let t = s - a;
    Two(s, (a - (s - t)) + (b - t))
}
fn halves(a: f64) -> (f64, f64) {
    let c = a * 134_217_729.0;
    let h = c - (c - a);
    (h, a - h)
}
fn times(a: f64, b: f64) -> Two {
    let p = a * b;
    let ((ah, al), (bh, bl)) = (halves(a), halves(b));
    Two(p, ((ah * bh - p) + ah * bl + al * bh) + al * bl)
}
impl Two {
    fn add(self, o: Two) -> Two {
        let (h, l) = (sum(self.0, o.0), sum(self.1, o.1));
        let m = sum(h.0, h.1 + l.0);
        sum(m.0, m.1 + l.1)
    }
    fn scale(self, c: f64) -> Two {
        let p = times(self.0, c);
        sum(p.0, p.1 + self.1 * c)
    }
    fn mul(self, o: Two) -> Two {
        let p = times(self.0, o.0);
        sum(p.0, p.1 + (self.0 * o.1 + self.1 * o.0))
    }
    fn over(self, c: f64) -> Two {
        let q = self.0 / c;
        let r = times(q, -c);
        sum(q, ((self.0 + r.0) + (r.1 + self.1)) / c)
    }
}

/// Node k of the left half: angle from the nearer end, sine and cosine of it, 1 - cosine, weight.
#[derive(Clone, Copy, Debug)]
pub struct Second {
    pub t: f64,
    pub cos: f64,
    pub gap: f64,
    pub w: f64,
}

/// The zero after one more step du of u = (x - 1)/2 from u, and the weight from dP/du there.
fn finish(u: f64, du: f64, slope: f64) -> Second {
    let y = -u * (1.0 + u);
    // w = 2/((1 - x^2) P'(x)^2); at a zero (1 - x^2) P'' = 2 x P', so ln w changes by -2 x dx/(1 - x^2)
    let w = 2.0 / (y * slope * slope) * (1.0 - (1.0 + 2.0 * u) * du / y);
    let gap = -2.0 * (u + du);
    Second { t: 2.0 * (gap / 2.0).sqrt().asin(), cos: 1.0 - gap, gap, w }
}

/// (P_n, dP_n/du) at x = 1 + 2 u
fn recurrence(n: u64, u: f64) -> (f64, f64) {
    let x = sum(1.0, 2.0 * u);
    let (mut p, mut q) = (x, Two(1.0, 0.0));
    for j in 1..n {
        let j = j as f64;
        let next = x.mul(p).scale(2.0 * j + 1.0).add(q.scale(-j)).over(j + 1.0);
        (p, q) = (next, p);
    }
    let d = x.mul(p).add(q.scale(-1.0));
    // (1 - x^2) P' = n (P_(n-1) - x P_n), dP/du = 2 P'
    (p.0, 2.0 * n as f64 * d.0 / (4.0 * u * (1.0 + u)))
}

fn at_one(n: u64, u: f64) -> (f64, f64) {
    let (mut c, mut p, mut d) = (Two(1.0, 0.0), Two(1.0, 0.0), Two(0.0, 0.0));
    for k in 1..=n {
        let j = k as f64;
        c = c.scale((n - k + 1) as f64).scale((n + k) as f64).scale(u).over(j * j);
        p = p.add(c);
        d = d.add(c.scale(j));
        if c.0.abs() * j < 1.0e-25 {
            break;
        }
    }
    (p.0, d.over(u).0)
}

/// Gamma(n + 1)/Gamma(n + 3/2) for n > 100. With c = n + 3/4 and f(n) f(n - 1/2) = 1/(n + 1/2) the logarithm is
/// -ln(c)/2 - 1/(64 c^2) + 5/(2048 c^4) - 61/(49152 c^6) + O(c^-8).
fn ratio(n: u64) -> f64 {
    let c = n as f64 + 0.75;
    let y = 1.0 / (c * c);
    ((y * (-1.0 / 64.0 + y * (5.0 / 2048.0 - y * 61.0 / 49152.0))).exp()) / c.sqrt()
}

/// (P_n(cos t), dP_n/dt) near zero number k. The phase (n + 1/2) t - pi/4 is (k - 1/2) pi + psi with a small psi.
fn stieltjes(n: u64, k: u64, t: f64) -> (f64, f64) {
    use std::f64::consts::{FRAC_PI_2, FRAC_PI_4, PI};
    let big = n as f64 + 0.5;
    let four = (4 * k - 1) as f64;
    let turn = times(four, FRAC_PI_4).add(sum(four * 3.061_616_997_868_383e-17, 0.0));
    let psi = times(big, t).add(turn.scale(-1.0)).0;
    let sign = if k % 2 == 0 { 1.0 } else { -1.0 };
    let (sin, cos) = t.sin_cos();
    let r = FRAC_PI_2 - t;
    let mut f = (2.0 / (PI * sin)).sqrt() * ratio(n);
    let (mut p, mut d) = (0.0, 0.0);
    let size = f;
    for m in 0..60 {
        let j = m as f64;
        let (s, c) = (psi - j * r).sin_cos();
        p += f * s;
        d += f * ((big + j) * c - (j + 0.5) * cos / sin * s);
        let next = f * (2.0 * j + 1.0) * (2.0 * j + 1.0) / (4.0 * (j + 1.0) * (2.0 * n as f64 + 2.0 * j + 3.0) * sin);
        if next >= f || next < 1.0e-19 * size {
            break;
        }
        f = next;
    }
    (sign * p, sign * d)
}

/// The second value for 1 <= k <= (n + 1)/2, n >= 1.
pub fn second(n: u64, k: u64) -> Second {
    use std::f64::consts::{FRAC_PI_2, PI};
    let big = n as f64 + 0.5;
    // Hale and Townsend 2013, (3.4)
    let b = (k as f64 - 0.25) * PI / big;
    let mut t = if 2 * k == n + 1 { FRAC_PI_2 } else { b + 1.0 / (8.0 * big * big * b.tan()) };
    if n > 100 && k > 8 {
        for _ in 0..6 {
            let (p, d) = stieltjes(n, k, t);
            let dt = -p / d;
            let phase = big * dt;
            if phase.abs() < 1.0e-5 && dt.abs() < 1.0e-9 * t {
                let (sin, cos) = t.sin_cos();
                // from P'' = -cot(t) P' - n (n + 1) P; what is left out is of third order in the phase times cot(t)/n
                let slope = d * (1.0 - dt * cos / sin + phase * phase / 2.0);
                let half = (t / 2.0).sin();
                return Second { t: t + dt, cos: cos - sin * dt, gap: 2.0 * half * half + sin * dt, w: 2.0 / (slope * slope) };
            }
            t += dt;
        }
        return Second { t: f64::NAN, cos: f64::NAN, gap: f64::NAN, w: f64::NAN };
    }
    let mut u = -(t / 2.0).sin() * (t / 2.0).sin();
    if 2 * k == n + 1 {
        u = -0.5;
    }
    for _ in 0..8 {
        let (p, d) = if n <= 100 { recurrence(n, u) } else { at_one(n, u) };
        let du = -p / d;
        if du.abs() < 1.0e-12 * u.abs() {
            return finish(u, du, d);
        }
        u += du;
    }
    Second { t: f64::NAN, cos: f64::NAN, gap: f64::NAN, w: f64::NAN }
}

fn far(a: f64, limit: f64) -> bool {
    !(a <= limit)
}

/// Nodes first, first + 1, ... of the rule with n nodes, each against its second value.
pub fn nodes(n: u64, first: u64, x: &[f64], w: &[f64]) -> Result<Seen, Refusal> {
    let mut seen = Seen::default();
    if x.is_empty() || x.len() != w.len() || first == 0 || n > 1_000_000_000 || first > n || x.len() as u64 > n - first + 1 {
        return Err(Refusal::Shape);
    }
    for ((k, &x), &w) in (first..).zip(x).zip(w) {
        let s = second(n, k.min(n + 1 - k));
        let left = 2 * k <= n;
        // near an end through 1 - |x|, which is exact there
        let e = if s.cos >= 0.5 { (if left { 1.0 + x } else { 1.0 - x }) - s.gap } else { x - if left { -s.cos } else { s.cos } }.abs();
        if far(e, X) {
            return Err(Refusal::Node(k, e));
        }
        let f = (w / s.w - 1.0).abs();
        if far(f, W) {
            return Err(Refusal::Weight(k, f));
        }
        seen.x = seen.x.max(e);
        seen.weight = seen.weight.max(f);
    }
    Ok(seen)
}

/// Angles (x = -cos t) and gaps 1 - |x| of nodes first, first + 1, ...
pub fn ends(n: u64, first: u64, angle: &[f64], gap: &[f64]) -> Result<Seen, Refusal> {
    let mut seen = Seen::default();
    if angle.is_empty() || angle.len() != gap.len() || first == 0 || n > 1_000_000_000 || first > n || angle.len() as u64 > n - first + 1 {
        return Err(Refusal::Shape);
    }
    for ((k, &t), &g) in (first..).zip(angle).zip(gap) {
        let s = second(n, k.min(n + 1 - k));
        let e = (t / if 2 * k <= n + 1 { s.t } else { std::f64::consts::PI - s.t } - 1.0).abs();
        if far(e, T) {
            return Err(Refusal::Angle(k, e));
        }
        let f = (g / s.gap - 1.0).abs();
        if far(f, T) {
            return Err(Refusal::Gap(k, f));
        }
        seen.angle = seen.angle.max(e);
        seen.gap = seen.gap.max(f);
    }
    Ok(seen)
}

/// A sum with the rounding errors carried along.
fn total(terms: impl Iterator<Item = f64>) -> f64 {
    let (mut s, mut e) = (0.0, 0.0);
    for t in terms {
        let r = sum(s, t);
        s = r.0;
        e += r.1;
    }
    s + e
}

/// sum w x^m = 2/(m + 1) for m = 0, 2, ..., 100, and 0 for m = 1, 3, 5, as far as m <= 2 n - 1.
pub fn moments(x: &[f64], w: &[f64]) -> Result<f64, Refusal> {
    let mut worst: f64 = 0.0;
    for m in [0, 1, 2, 3, 4, 5].into_iter().chain((6..=100).step_by(2)) {
        if x.len() != w.len() || i64::from(m) > 2 * x.len() as i64 - 1 {
            continue;
        }
        let s = total(x.iter().zip(w).map(|(x, w)| w * x.powi(m)));
        let e = (s - if m % 2 == 0 { 2.0 / f64::from(m + 1) } else { 0.0 }).abs();
        if far(e, 1.0e-15) {
            return Err(Refusal::Moment(m as u32, e));
        }
        worst = worst.max(e);
    }
    Ok(worst)
}

/// sum w cos(a x) = 2 sin(a)/a for five a up to n/2; nothing for n < 20, where the rule itself is not exact enough.
/// The nodes are rounded, by about 2^-54, which a multiplies: the limit is 1e-15 + 5e-16 a/sqrt(n), about five standard deviations.
pub fn waves(x: &[f64], w: &[f64]) -> Result<f64, Refusal> {
    let mut worst: f64 = 0.0;
    let n = x.len() as f64;
    for part in [0.01, 0.1, 0.23, 0.37, 0.5] {
        let a = (n * part).max(0.5);
        if x.len() < 20 || x.len() != w.len() {
            continue;
        }
        let term = |(x, w): (&f64, &f64)| {
            let y = times(a, *x);
            w * (y.0.cos() - y.1 * y.0.sin())
        };
        let e = (total(x.iter().zip(w).map(term)) - 2.0 * a.sin() / a).abs();
        if far(e, 1.0e-15 + 5.0e-16 * a / n.sqrt()) {
            return Err(Refusal::Wave(a, e));
        }
        worst = worst.max(e);
    }
    Ok(worst)
}

/// A whole rule: order, symmetry bit for bit, every node, the sums.
pub fn whole(x: &[f64], w: &[f64]) -> Result<Seen, Refusal> {
    let n = x.len() as u64;
    if x.len() != w.len() || n == 0 {
        return Err(Refusal::Shape);
    }
    for (k, p) in (2..).zip(x.windows(2)) {
        if !(p[0] < p[1] || n >= 200_000_000 && p[0] == p[1]) {
            return Err(Refusal::Order(k));
        }
    }
    for (k, ((a, b), (v, u))) in (1..).zip(x.iter().zip(x.iter().rev()).zip(w.iter().zip(w.iter().rev()))) {
        if *a != -*b || v != u {
            return Err(Refusal::Symmetry(k));
        }
    }
    let seen = nodes(n, 1, x, w)?;
    Ok(Seen { moment: moments(x, w)?, wave: waves(x, w)?, ..seen })
}
