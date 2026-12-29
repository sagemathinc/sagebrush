//! An independent check of the eigenvalues and eigenvectors of P(z) = A_0 + z A_1 + ... + z^d A_d. It shares no code with
//! `polyeig` and uses no crate. Matrices are stored by columns as (re, im) pairs. Every refusal is an `Err` with its reason.
//!
//! Three things are judged: each pair by its residual, computed with pairs of doubles (`dd.rs`); that the set is complete, by
//! comparing det P(t) with the product of (beta_j t - alpha_j) at many t; and order and form.
#[allow(dead_code)]
mod dd;
use dd::Dw;

pub type C = (f64, f64);

/// What is to be judged. `y` and `eta_left` may be empty.
pub struct Claim<'a> {
    pub alpha: &'a [C],
    pub beta: &'a [f64],
    pub x: &'a [C],
    pub eta: &'a [f64],
    pub y: &'a [C],
    pub eta_left: &'a [f64],
    /// the coefficients are real: exact conjugate pairs are expected
    pub real: bool,
}
#[derive(Clone, Copy, Debug, Default)]
pub struct Report {
    /// the largest backward errors, computed here
    pub eta: f64,
    pub eta_left: f64,
    /// points where the determinant could decide something, and the largest discrepancy there as a part of what is allowed
    pub points: usize,
    pub determinant: f64,
}

#[derive(Clone, Copy)]
struct Z(Dw, Dw);
impl Z {
    fn of(x: C) -> Z {
        Z(Dw::from_f64(x.0), Dw::from_f64(x.1))
    }
    fn plus(self, o: Z) -> Z {
        Z(self.0 + o.0, self.1 + o.1)
    }
    fn times(self, o: Z) -> Z {
        Z(self.0 * o.0 - self.1 * o.1, self.0 * o.1 + self.1 * o.0)
    }
}
fn times(a: C, b: C) -> C {
    (a.0 * b.0 - a.1 * b.1, a.0 * b.1 + a.1 * b.0)
}
fn size(a: C) -> f64 {
    a.0.hypot(a.1)
}
fn inverse(a: C) -> C {
    let s = size(a);
    (a.0 / s / s, -a.1 / s / s)
}
fn norm(x: &[C]) -> f64 {
    x.iter().fold(0.0, |s, z| size((s, size(*z))))
}
/// e with 2^e <= x < 2^(e+1), x > 0, by repeated scaling
fn power(mut x: f64) -> i32 {
    let mut e = 0;
    while x >= 2.0 {
        x /= 2.0;
        e += 1;
    }
    while x < 1.0 {
        x *= 2.0;
        e -= 1;
    }
    e
}
fn scale(mut x: f64, mut e: i32) -> f64 {
    while e != 0 {
        let s = e.clamp(-900, 900);
        x *= 2.0f64.powi(s);
        e -= s;
    }
    x
}
fn largest(a: &[C]) -> f64 {
    a.iter().fold(0.0, |m, z| m.max(z.0.abs()).max(z.1.abs()))
}
/// ||A||_2 from below, by the power method on A^H A from a full start; `a`'s entries are below 2.
fn two_norm(a: &[C], n: usize) -> f64 {
    let mut x: Vec<C> = (0..n).map(|i| (1.0 + 0.3 * ((i * i) as f64).sin(), 0.4 * (i as f64).cos())).collect();
    let mut s = 0.0;
    for _ in 0..60 {
        let l = norm(&x);
        if l == 0.0 {
            return s;
        }
        x.iter_mut().for_each(|z| *z = (z.0 / l, z.1 / l));
        let mut y = vec![(0.0, 0.0); n];
        for j in 0..n {
            for i in 0..n {
                let p = times(a[i + j * n], x[j]);
                y[i] = (y[i].0 + p.0, y[i].1 + p.1);
            }
        }
        s = norm(&y).max(s);
        for j in 0..n {
            x[j] = (0..n).fold((0.0, 0.0), |s, i| {
                let p = times((a[i + j * n].0, -a[i + j * n].1), y[i]);
                (s.0 + p.0, s.1 + p.1)
            });
        }
    }
    s
}

/// The polynomial with 2^e[i] taken out of each coefficient; e is None for a coefficient that is 0.
struct Poly {
    n: usize,
    d: usize,
    a: Vec<Vec<C>>,
    e: Vec<Option<i32>>,
    norm: Vec<f64>,
}

/// ||P(alpha, beta) x|| / (sum |alpha|^i beta^(d-i) ||A_i|| ||x||), or the same for x^H P if `left`; 0 where the denominator is 0.
fn eta(p: &Poly, alpha: C, beta: f64, x: &[C], left: bool) -> f64 {
    let n = p.n;
    // log2 |alpha^i beta^(d-i) A_i|: everything is scaled by the largest
    let (m, b) = (size((scale(alpha.0, -big(alpha)), scale(alpha.1, -big(alpha)))), beta);
    let la = if alpha == (0.0, 0.0) { None } else { Some(big(alpha)) };
    let lb = if b == 0.0 { None } else { Some(power(b)) };
    let unit = if la.is_some() { (scale(alpha.0, -big(alpha)), scale(alpha.1, -big(alpha))) } else { (0.0, 0.0) };
    let bu = lb.map_or(0.0, |l| scale(b, -l));
    let exp: Vec<Option<i32>> = (0..=p.d)
        .map(|i| {
            let mut e = p.e[i]?;
            if i > 0 {
                e += la? * i as i32;
            }
            if i < p.d {
                e += lb? * (p.d - i) as i32;
            }
            Some(e)
        })
        .collect();
    let Some(top) = exp.iter().flatten().max().copied() else { return 0.0 };
    let mut r = vec![Z::of((0.0, 0.0)); n];
    let mut den = 0.0;
    for i in 0..=p.d {
        let Some(e) = exp[i] else { continue };
        if e < top - 400 {
            continue;
        }
        let mut c = Z::of((1.0, 0.0));
        (0..i).for_each(|_| c = c.times(Z::of(unit)));
        (0..p.d - i).for_each(|_| c = c.times(Z::of((bu, 0.0))));
        c = c.times(Z::of((scale(1.0, e - top), 0.0)));
        den += p.norm[i] * scale(1.0, e - top) * m.powi(i as i32) * bu.powi((p.d - i) as i32);
        for j in 0..n {
            for k in 0..n {
                // (row k, column j) of A_i x, or x^H A_i written as column j, row k
                if left {
                    let f = Z::of((x[k].0, -x[k].1)).times(c);
                    r[j] = r[j].plus(Z::of(p.a[i][k + j * n]).times(f));
                } else {
                    let f = Z::of(x[j]).times(c);
                    r[k] = r[k].plus(Z::of(p.a[i][k + j * n]).times(f));
                }
            }
        }
    }
    let r: Vec<C> = r.iter().map(|z| (z.0.hi, z.1.hi)).collect();
    norm(&r) / (den * norm(x))
}
fn big(z: C) -> i32 {
    let m = z.0.abs().max(z.1.abs());
    if m == 0.0 { 0 } else { power(m) }
}

/// ln |det M| , a unit number for its phase, and ||M^-1||_F, by Gauss and Jordan with row exchanges. None if M is singular.
fn determinant(m: &[C], n: usize) -> Option<(f64, C, f64)> {
    let mut a = m.to_vec();
    let mut b: Vec<C> = (0..n * n).map(|i| if i % (n + 1) == 0 { (1.0, 0.0) } else { (0.0, 0.0) }).collect();
    let (mut log, mut phase) = (0.0, (1.0, 0.0));
    for j in 0..n {
        let r = (j..n).fold(j, |r, i| if size(a[i + j * n]) > size(a[r + j * n]) { i } else { r });
        let v = a[r + j * n];
        if !(size(v) > 0.0) {
            return None;
        }
        if r != j {
            phase = (-phase.0, -phase.1);
            for c in 0..n {
                a.swap(j + c * n, r + c * n);
                b.swap(j + c * n, r + c * n);
            }
        }
        log += size(v).ln();
        phase = times(phase, (v.0 / size(v), v.1 / size(v)));
        phase = (phase.0 / size(phase), phase.1 / size(phase));
        let w = inverse(v);
        for m in [&mut a, &mut b] {
            (0..n).for_each(|c| m[j + c * n] = times(m[j + c * n], w));
        }
        for i in (0..n).filter(|i| *i != j) {
            let f = a[i + j * n];
            if f == (0.0, 0.0) {
                continue;
            }
            for m in [&mut a, &mut b] {
                for c in 0..n {
                    let p = times(f, m[j + c * n]);
                    m[i + c * n] = (m[i + c * n].0 - p.0, m[i + c * n].1 - p.1);
                }
            }
        }
    }
    let s = norm(&b);
    s.is_finite().then_some((log, phase, s))
}

/// Judges a claimed solution. Pairs may have a backward error of at most `limit`; claimed errors must agree with those computed
/// here; the sizes of the pairs must ascend, and of two conjugate neighbours the one with the negative argument is first; vectors have
/// norm 1 and the phase of SPEC.md, and max(|alpha|, beta) is 1; if `real`, eigenvalues and vectors come in exact conjugate pairs. `z`, `kappa` and `chordal` aren't looked at.
/// `Ok` says something about the set as a whole only where the determinant could decide: look at `Report::points`. With 0 or 1 points,
/// or where the lost eigenvalue is as ill-conditioned as 1/limit, a set with an eigenvalue missing is accepted.
pub fn verify(a: &[Vec<C>], n: usize, c: &Claim, limit: f64) -> Result<Report, String> {
    let d = a.len().checked_sub(1).filter(|d| *d > 0).ok_or("no polynomial")?;
    let count = d * n;
    if a.iter().any(|a| a.len() != n * n) || !(limit > 0.0 && limit < 1.0) {
        return Err("the question makes no sense".into());
    }
    if c.alpha.len() != count || c.beta.len() != count {
        return Err(format!("{} eigenvalues, not {count}", c.alpha.len()));
    }
    if c.x.len() != count * n || c.eta.len() != count || (!c.y.is_empty() && (c.y.len() != count * n || c.eta_left.len() != count)) {
        return Err("a result has the wrong length".into());
    }
    let finite = |v: &[C]| v.iter().all(|z| z.0.is_finite() && z.1.is_finite());
    if !finite(c.alpha) || !finite(c.x) || !finite(c.y) || !c.beta.iter().all(|b| b.is_finite() && *b >= 0.0) || !a.iter().all(|a| finite(a)) {
        return Err("a number is not finite, or a beta is negative".into());
    }
    let mut p = Poly { n, d, a: Vec::new(), e: Vec::new(), norm: Vec::new() };
    for a in a {
        let m = largest(a);
        let e = (m > 0.0).then(|| power(m));
        let a: Vec<C> = a.iter().map(|z| (scale(z.0, -e.unwrap_or(0)), scale(z.1, -e.unwrap_or(0)))).collect();
        p.norm.push(two_norm(&a, n));
        p.a.push(a);
        p.e.push(e);
    }
    let mut out = Report::default();
    for j in 0..count {
        let (al, be) = (c.alpha[j], c.beta[j]);
        if al == (0.0, 0.0) && be == 0.0 {
            return Err(format!("pair {j} is (0, 0)"));
        }
        for (v, claimed, left) in [(c.x, c.eta, false), (c.y, c.eta_left, true)] {
            if v.is_empty() {
                continue;
            }
            let v = &v[j * n..(j + 1) * n];
            if !((norm(v) - 1.0).abs() < 1e-13 * (n as f64 + 10.0)) {
                return Err(format!("vector {j} has norm {}", norm(v)));
            }
            // the first of the largest entries (up to 1e-6, give or take rounding) is real and positive
            let top = v.iter().fold(0.0, |m: f64, z| m.max(size(*z)));
            let first = |t: f64| v.iter().find(|z| size(**z) >= top * (1.0 - t)).is_some_and(|z| z.0 > 0.0 && z.1 == 0.0);
            if !first(1.001e-6) && !first(0.999e-6) {
                return Err(format!("vector {j} has another phase"));
            }
            let e = eta(&p, al, be, v, left);
            if !(e <= limit) {
                return Err(format!("pair {j}, left {left}: backward error {e:e}"));
            }
            // (their rounding, and the 2-norms that are only approached from below here)
            if !((e - claimed[j]).abs() <= 0.1 * e + 4e-16 * (n * d) as f64) {
                return Err(format!("pair {j}, left {left}: claimed {:e}, computed {e:e}", claimed[j]));
            }
            if left { out.eta_left = out.eta_left.max(e) } else { out.eta = out.eta.max(e) }
        }
    }
    let number = |j: usize| -> (Option<i32>, C, f64) {
        // alpha/beta = 2^e times a quotient of numbers of size 1 to 3
        let (ea, eb) = (big(c.alpha[j]), if c.beta[j] > 0.0 { power(c.beta[j]) } else { 0 });
        ((c.beta[j] > 0.0).then_some(ea - eb), (scale(c.alpha[j].0, -ea), scale(c.alpha[j].1, -ea)), scale(c.beta[j], -eb))
    };
    for j in 0..count {
        // the larger of |alpha| and beta is 1, but for quotients beyond 2^+-900
        let (al, be) = (size(c.alpha[j]), c.beta[j]);
        let far = al > 0.0 && be > 0.0 && (power(al) - power(be)).abs() > 898;
        if !far && !((al.max(be) - 1.0).abs() < 1e-15) {
            return Err(format!("pair {j} isn't scaled: {al:e}, {be:e}"));
        }
    }
    for j in 1..count {
        let ((e0, a0, b0), (e1, a1, b1)) = (number(j - 1), number(j));
        let fine = match (e0, e1) {
            (_, None) => true,
            (None, Some(_)) => false,
            (Some(_), _) if a0 == (0.0, 0.0) => true,
            (Some(e0), Some(e1)) => a1 != (0.0, 0.0) && scale(size(a0) * b1, (e0 - e1).clamp(-2000, 2000)) <= size(a1) * b0 * (1.0 + 1e-14),
        };
        if !fine {
            return Err(format!("pairs {} and {j} are out of order", j - 1));
        }
        if c.beta[j] == c.beta[j - 1] && c.alpha[j] == (c.alpha[j - 1].0, -c.alpha[j - 1].1) && c.alpha[j].1 < 0.0 {
            return Err(format!("the arguments of the pairs {} and {j} are out of order", j - 1));
        }
    }
    if c.real {
        let mut j = 0;
        while j < count {
            if c.alpha[j].1 != 0.0 {
                let twin = (0..count).filter(|k| c.alpha[*k] == (c.alpha[j].0, -c.alpha[j].1) && c.beta[*k] == c.beta[j]).count();
                let same = (0..count).filter(|k| c.alpha[*k] == c.alpha[j] && c.beta[*k] == c.beta[j]).count();
                if twin != same {
                    return Err(format!("pair {j} has no conjugate"));
                }
                // and one of its twins has the conjugate vectors
                let conj = |v: &[C], k: usize| v.is_empty() || (0..n).all(|i| v[k * n + i] == (v[j * n + i].0, -v[j * n + i].1));
                if !(0..count).any(|k| c.alpha[k] == (c.alpha[j].0, -c.alpha[j].1) && c.beta[k] == c.beta[j] && conj(c.x, k) && conj(c.y, k)) {
                    return Err(format!("the vectors of pair {j} have no conjugates"));
                }
            }
            j += 1;
        }
    }
    complete(&p, c, out.eta.max(out.eta_left), &mut out)?;
    Ok(out)
}

/// det P(t) = const * prod (beta_j t - alpha_j). The points lie on circles between and around the sizes of the eigenvalues.
/// If the eigenvalues are those of P + E with ||E_i|| <= delta ||A_i||, then at each t, to first order, the logarithm of the
/// determinant is off by at most ||P(t)^-1||_F sqrt(n) delta sum |t|^i ||A_i||.
/// That is an assumption: small backward errors only give one E for each pair, not one E for all. With norms many orders of magnitude
/// apart there may be no common one, and then a set can be refused in which every eigenvalue is as good as its condition number allows.
fn complete(p: &Poly, c: &Claim, worst: f64, out: &mut Report) -> Result<(), String> {
    let (n, d) = (p.n, p.d);
    let count = n * d;
    if count == 0 {
        return Ok(());
    }
    let delta = 30.0 * count as f64 * worst.max(2.2e-16);
    let mut circles: Vec<i32> = Vec::new();
    for j in 0..count {
        if c.beta[j] > 0.0 && c.alpha[j] != (0.0, 0.0) {
            let e = big(c.alpha[j]) - power(c.beta[j]);
            circles.extend([e - 1, e + 2]);
        }
    }
    circles.extend([0]);
    circles.sort();
    circles.dedup();
    let step = circles.len().div_ceil(24);
    let mut seen: Vec<(f64, C, f64)> = Vec::new();
    for (k, e) in circles.iter().step_by(step).enumerate() {
        for turn in 0..2 {
            let angle = 0.7 + 2.0 * k as f64 + 2.4 * turn as f64;
            let u = (angle.cos(), angle.sin());
            // P(2^e u) / 2^top
            let ex: Vec<Option<i32>> = (0..=d).map(|i| Some(p.e[i]? + e * i as i32)).collect();
            let Some(top) = ex.iter().flatten().max().copied() else { return Err("the polynomial is 0".into()) };
            let mut m = vec![(0.0, 0.0); n * n];
            let (mut w, mut sum) = ((1.0, 0.0), 0.0);
            for i in 0..=d {
                if let Some(x) = ex[i] {
                    let s = scale(1.0, x - top);
                    sum += s * p.norm[i];
                    for (m, a) in m.iter_mut().zip(&p.a[i]) {
                        let q = times(*a, w);
                        *m = (m.0 + s * q.0, m.1 + s * q.1);
                    }
                }
                w = times(w, u);
            }
            let Some((mut log, mut phase, inv)) = determinant(&m, n) else { continue };
            let allowed = inv * (n as f64).sqrt() * delta * sum;
            if !(allowed < 0.1) {
                continue;
            }
            log += (n as f64) * top as f64 * 2.0f64.ln();
            for j in 0..count {
                // (beta 2^e u - alpha) = 2^s q
                let eb = if c.beta[j] > 0.0 { power(c.beta[j]) + e } else { i32::MIN / 2 };
                let ea = if c.alpha[j] != (0.0, 0.0) { big(c.alpha[j]) } else { i32::MIN / 2 };
                let s = ea.max(eb);
                let b = if c.beta[j] > 0.0 { scale(scale(c.beta[j], -power(c.beta[j])), (eb - s).max(-2000)) } else { 0.0 };
                let a = if ea > i32::MIN / 2 { (scale(scale(c.alpha[j].0, -ea), (ea - s).max(-2000)), scale(scale(c.alpha[j].1, -ea), (ea - s).max(-2000))) } else { (0.0, 0.0) };
                let q = (b * u.0 - a.0, b * u.1 - a.1);
                if q == (0.0, 0.0) {
                    return Err("an eigenvalue at a point where P is regular".into());
                }
                log -= size(q).ln() + s as f64 * 2.0f64.ln();
                phase = times(phase, (q.0 / size(q), -q.1 / size(q)));
                phase = (phase.0 / size(phase), phase.1 / size(phase));
            }
            seen.push((log, phase, allowed + 1e-13 * (count as f64 + log.abs())));
        }
    }
    out.points = seen.len();
    let Some(base) = seen.iter().copied().min_by(|a, b| a.2.total_cmp(&b.2)) else { return Ok(()) };
    for s in &seen {
        let q = times(s.1, (base.1.0, -base.1.1));
        let off = (s.0 - base.0).abs() + (q.0 - 1.0).hypot(q.1);
        let part = off / (3.0 * (s.2 + base.2));
        out.determinant = out.determinant.max(part);
        if !(part <= 1.0) {
            return Err(format!("the determinant doesn't fit the eigenvalues: off by {off:e}, allowed {:e}", 3.0 * (s.2 + base.2)));
        }
    }
    Ok(())
}
