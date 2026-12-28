//! Checks an AAA approximation, its error and its poles, residues and zeros, from the numbers alone, in double-double
//! arithmetic (dd.rs). Shares no code with the pack. Complex numbers are pairs (re, im).
//! Every function returns Err with the reason of the first thing that is wrong. NaN anywhere is a refusal; an infinite
//! number is accepted only where the true one lies outside the range of f64 or SPEC.md's formula for it is infinite.
//! Not checked, because the numbers alone don't show it: the order of the support points, `errors`, `CleanUp`.

#[allow(dead_code)]
mod dd;
use dd::Dw;

pub type P = (f64, f64);
const U: f64 = 1.1102230246251565e-16;

/// Complex double-double.
#[derive(Clone, Copy, Debug)]
struct Z {
    re: Dw,
    im: Dw,
}

impl Z {
    const O: Z = Z { re: Dw::ZERO, im: Dw::ZERO };
    fn of(p: P) -> Z {
        Z { re: Dw::from_f64(p.0), im: Dw::from_f64(p.1) }
    }
    fn add(self, o: Z) -> Z {
        Z { re: self.re.add(o.re), im: self.im.add(o.im) }
    }
    fn sub(self, o: Z) -> Z {
        Z { re: self.re.sub(o.re), im: self.im.sub(o.im) }
    }
    fn mul(self, o: Z) -> Z {
        Z { re: self.re.mul(o.re).sub(self.im.mul(o.im)), im: self.re.mul(o.im).add(self.im.mul(o.re)) }
    }
    fn conj(self) -> Z {
        Z { re: self.re, im: self.im.neg() }
    }
    fn real(self, s: Dw) -> Z {
        Z { re: self.re.mul(s), im: self.im.mul(s) }
    }
    fn pow2(self, k: i32) -> Z {
        // (mul_pow2 goes to 2^1000 at most)
        let (a, b, c) = (k / 3, k / 3, k - 2 * (k / 3));
        let part = |x: Dw| x.mul_pow2(a).mul_pow2(b).mul_pow2(c);
        Z { re: part(self.re), im: part(self.im) }
    }
    fn sq(self) -> Dw {
        self.re.sqr().add(self.im.sqr())
    }
    fn abs(self) -> f64 {
        self.re.to_f64().hypot(self.im.to_f64())
    }
    /// self / o; o's size is brought to about 1 first
    fn div(self, o: Z) -> Z {
        let k = -log2(o.abs());
        let o = Z { re: o.re.mul_pow2(k), im: o.im.mul_pow2(k) };
        let q = self.mul(o.conj()).real(Dw::ONE.div(o.sq()));
        Z { re: q.re.mul_pow2(k), im: q.im.mul_pow2(k) }
    }
}

fn log2(x: f64) -> i32 {
    if x > 0.0 && x.is_finite() {
        x.log2().floor() as i32
    } else {
        0
    }
}

/// x 2^e in steps that stay in range
fn shift(mut x: f64, mut e: i32) -> f64 {
    while e != 0 && x != 0.0 && x.is_finite() {
        let k = e.clamp(-500, 500);
        x *= 2f64.powi(k);
        e -= k;
    }
    x
}

/// A number of any size, z 2^e.
type W = (Z, i32);

fn wide(z: Z) -> W {
    let e = log2(z.abs());
    (z.pow2(-e), e)
}

fn wide_of(p: P) -> W {
    let e = size(&[p]);
    (Z::of(shifted(&[p], -e)[0]), e)
}

fn times(a: W, b: W) -> W {
    let (z, e) = wide(a.0.mul(b.0));
    (z, e + a.1 + b.1)
}

fn over(a: W, b: W) -> W {
    let (z, e) = wide(a.0.div(b.0));
    (z, e + a.1 - b.1)
}

fn total(t: &[W]) -> W {
    let top = t.iter().filter(|t| t.0.abs() > 0.0).map(|t| t.1).max().unwrap_or(0);
    // (below 2^-1000 of the largest a term counts for nothing)
    let (z, e) = wide(t.iter().filter(|t| t.1 >= top - 900).fold(Z::O, |s, t| s.add(t.0.pow2(t.1 - top))));
    (z, e + top)
}

/// Is `x` the number want 2^e rounded, within tol (in units of 2^e)? A part of x is infinite only if it is out of range.
fn same(x: P, want: Z, e: i32, tol: f64) -> bool {
    let miss = |x: f64, want: Dw| {
        if x.is_infinite() {
            let far = shift(want.to_f64().abs() + tol, e) >= f64::MAX * (1.0 - 1e-12);
            // (the sign of a part that is all rounding error says nothing)
            let sign = want.to_f64().abs() <= tol || (x > 0.0) == (want.to_f64() > 0.0);
            return if far && sign { 0.0 } else { f64::INFINITY };
        }
        Dw::from_f64(shift(x, -e)).sub(want).to_f64()
    };
    miss(x.0, want.re).hypot(miss(x.1, want.im)) <= tol + shift(1e-322, -e)
}

fn shifted(p: &[P], e: i32) -> Vec<P> {
    p.iter().map(|p| (shift(p.0, e), shift(p.1, e))).collect()
}

fn size(p: &[P]) -> i32 {
    let m = p.iter().fold(0.0f64, |m, p| m.max(p.0.abs()).max(p.1.abs()));
    if m == 0.0 {
        return 0;
    }
    // (log2 of a subnormal number is right too)
    m.log2().floor() as i32
}

fn finite(p: &[P], what: &str) -> Result<(), String> {
    match p.iter().position(|p| !(p.0.is_finite() && p.1.is_finite())) {
        Some(i) => Err(format!("{what} {i} is not finite")),
        None => Ok(()),
    }
}

pub struct FitReport<'a> {
    pub support: &'a [usize],
    pub dropped: &'a [usize],
    pub points: &'a [P],
    pub values: &'a [P],
    pub weights: &'a [P],
    pub tol: f64,
    pub max_error: f64,
    pub relative_error: f64,
    pub error_bound: f64,
    pub converged: bool,
}

/// What rounding in binary64 is likely to do to n(x) / d(x) computed as SPEC.md says: with T_j the terms of d and r the
/// value, a relative error t_j of T_j changes the value by t_j T_j (f_j - r) / d, as it is in n and in d; a product
/// T_j f_j and each partial sum of n and of d are rounded once more. All of these at their largest, but added as squares:
/// they don't all go the same way. An estimate, not a bound.
fn likely(x: Z, r: Z, z: &[Z], f: &[Z], w: &[Z]) -> f64 {
    let near = z.iter().map(|z| x.sub(*z).abs()).fold(f64::INFINITY, f64::min);
    let (mut n, mut d, mut ad, mut s) = (Z::O, Z::O, 0.0, 0.0f64);
    for j in 0..z.len() {
        let t = w[j].real(Dw::from_f64(near)).div(x.sub(z[j]));
        let p = t.mul(f[j]);
        n = n.add(p);
        d = d.add(t);
        ad += t.abs();
        s = s.hypot(2.0 * t.abs() * f[j].sub(r).abs()).hypot(p.abs()).hypot(n.abs()).hypot(d.abs() * r.abs());
    }
    let low = d.abs() - (z.len() as f64 + 16.0) * U * ad;
    if low > 0.0 { U * s / low + 1e-300 } else { f64::INFINITY }
}

/// n(x) / d(x), an estimate of what rounding in binary64 can do to it, and the largest bound that SPEC.md's formula
/// ("Rounding error of a value") can give for it; None at a pole.
fn value(x: Z, z: &[Z], f: &[Z], w: &[Z]) -> Option<(Z, f64, f64)> {
    let near = z.iter().map(|z| x.sub(*z).abs()).fold(f64::INFINITY, f64::min);
    let (mut n, mut d, mut an, mut ad) = (Z::O, Z::O, 0.0, 0.0);
    for j in 0..z.len() {
        let e = x.sub(z[j]);
        let q = w[j].real(Dw::from_f64(near)).div(e);
        n = n.add(q.mul(f[j]));
        d = d.add(q);
        an += q.mul(f[j]).abs();
        ad += q.abs();
    }
    if d.abs() == 0.0 {
        return None;
    }
    let r = n.div(d);
    // (each sum and each modulus in the formula is itself rounded: twice the error)
    let (g, t) = (2.0 * (z.len() as f64 + 16.0) * U, 2e-300 * z.len() as f64);
    let low = d.abs() - (g * ad + t);
    let most = if low > 0.0 { ((g * an + t) + r.abs() * (g * ad + t)) / low + 20.0 * U * r.abs() } else { f64::INFINITY };
    Some((r, (z.len() as f64 + 20.0) * 4.0 * U * (an + r.abs() * ad) / d.abs(), most))
}

/// The support points are samples with their values, the weights have length 1 and the stated phase, they minimize
/// ||A w|| (compared with the eigenvalues of A^H A), and the errors are what they are said to be.
pub fn check_fit(z: &[P], f: &[P], r: &FitReport) -> Result<(), String> {
    let m = r.support.len();
    if z.len() != f.len() || r.points.len() != m || r.values.len() != m || r.weights.len() != m || m == 0 {
        return Err("lengths differ".into());
    }
    finite(z, "point")?;
    finite(f, "value")?;
    finite(r.weights, "weight")?;
    let mut role = vec![0; z.len()];
    for (j, &i) in r.support.iter().enumerate() {
        if i >= z.len() || role[i] != 0 {
            return Err(format!("support index {i} is out of range or used twice"));
        }
        role[i] = 1;
        if r.points[j] != z[i] || r.values[j] != f[i] {
            return Err(format!("support point {j} is not sample {i}"));
        }
        if r.weights[j] == (0.0, 0.0) {
            return Err(format!("weight {j} is 0"));
        }
    }
    for &i in r.dropped {
        if i >= z.len() || role[i] != 0 {
            return Err(format!("dropped index {i} is out of range or used twice"));
        }
        role[i] = 2;
    }
    let len = r.weights.iter().fold(Dw::ZERO, |s, w| s.add(Z::of(*w).sq())).to_f64();
    if !((len - 1.0).abs() <= (m as f64 + 20.0) * 4.0 * U) {
        return Err(format!("||w||^2 = {len}"));
    }
    let big = r.weights.iter().fold(0.0f64, |b, w| b.max(w.0.hypot(w.1)));
    if !r.weights.iter().any(|w| w.1 == 0.0 && w.0 > 0.0 && w.0 >= big * (1.0 - 1e-14)) {
        return Err("no largest weight is real and positive".into());
    }

    let (ez, ef) = (size(z), size(f));
    let (zs, fs) = (shifted(z, -ez), shifted(f, -ef));
    let zz: Vec<Z> = zs.iter().map(|p| Z::of(*p)).collect();
    let ff: Vec<Z> = fs.iter().map(|p| Z::of(*p)).collect();
    let pick = |v: &[Z]| r.support.iter().map(|&i| v[i]).collect::<Vec<Z>>();
    let (sz, sf, sw) = (pick(&zz), pick(&ff), r.weights.iter().map(|w| Z::of(*w)).collect::<Vec<Z>>());
    let fmax = ff.iter().fold(0.0f64, |m, f| m.max(f.abs()));

    // the errors
    // (the largest exact error; the least and the largest that rounding makes of it; the largest bound)
    // The proved bound b supposes that all roundings go the same way. The estimate `likely`, with one rounding of the
    // quotient, is nearer to the truth: at the samples of 137940 fits an honest value was off by at most 2.13 of it. 3 of
    // it are allowed, and the rounding of the difference. What this lets through: an error that is wrong by less than
    // that. So where the whole error is of this size, near 1e-15 of the largest value, any smaller one passes too, even 0.
    let (mut worst, mut least, mut most, mut bound) = (0.0f64, 0.0f64, 0.0f64, 0.0f64);
    for i in 0..z.len() {
        if role[i] == 1 {
            continue;
        }
        match value(zz[i], &sz, &sf, &sw) {
            Some((v, _, b)) => {
                let e = v.sub(ff[i]).abs();
                if e.is_nan() {
                    return Err(format!("no value at sample {i}"));
                }
                worst = worst.max(e);
                bound = bound.max(e + 2.0 * b + 4.0 * U * e);
                let b = 3.0 * (likely(zz[i], v, &sz, &sf, &sw) + U * v.abs()) + 4.0 * U * e;
                least = least.max(e - b);
                most = most.max(e + b);
            }
            None => (worst, most, bound) = (f64::INFINITY, f64::INFINITY, f64::INFINITY),
        }
    }
    for (what, x) in [("max_error", r.max_error), ("relative_error", r.relative_error), ("error_bound", r.error_bound)] {
        if x.is_nan() || x < 0.0 {
            return Err(format!("{what} is {x}"));
        }
    }
    if fmax == 0.0 && (r.max_error, r.relative_error) != (0.0, 0.0) {
        return Err("all values are 0, but the error isn't".into());
    }
    let said = r.relative_error * fmax;
    if !(said >= least - 4.0 * U * least) {
        return Err(format!("the largest error is {:e}, not {said:e} (scaled)", worst));
    }
    // (a sample at which the formula has no digits left can count as infinitely wrong)
    if !(said <= most + 4.0 * U * most) {
        return Err(format!("the error is overstated: {said:e}, really {worst:e} (scaled)"));
    }
    let tiny = 1e-322;
    if !(r.error_bound >= shift(worst, ef) * (1.0 - 1e-13) - tiny) {
        return Err(format!("the error {:e} exceeds the bound {:e}", shift(worst, ef), r.error_bound));
    }
    if !(r.error_bound <= shift(bound, ef) * (1.0 + 1e-9) + 10.0 * tiny) {
        return Err(format!("the bound {:e} is larger than its formula allows ({:e})", r.error_bound, shift(bound, ef)));
    }
    let want = shift(said, ef);
    let agree = if r.max_error.is_infinite() || want.is_infinite() {
        r.max_error.min(want) >= f64::MAX * (1.0 - 1e-13)
    } else {
        // (a relative error below 2^-1022 has lost digits, which count when the values are large)
        (r.max_error - want).abs() <= 1e-14 * want + tiny + shift(1e-323 * fmax, ef)
    };
    if !agree {
        return Err("max_error and relative_error don't agree".into());
    }
    if r.converged != (r.relative_error <= r.tol) {
        return Err("converged is wrong".into());
    }

    // the weights
    let rows: Vec<usize> = (0..z.len()).filter(|&i| role[i] == 0).collect();
    let cols: Vec<usize> = r.support.iter().chain(r.dropped).copied().collect();
    let n = cols.len();
    let mut a: Vec<Vec<Z>> = cols.iter().map(|&j| rows.iter().map(|&i| ff[i].sub(ff[j]).div(zz[i].sub(zz[j]))).collect()).collect();
    // (largest entry about 1: the fourth powers below must stay in the range)
    let big = log2(a.iter().flatten().fold(0.0f64, |m, x| m.max(x.abs())));
    a.iter_mut().flatten().for_each(|x| *x = x.pow2(-big));
    let mut g = vec![Z::O; n * n];
    for i in 0..n {
        for j in 0..n {
            g[i * n + j] = a[i].iter().zip(&a[j]).fold(Z::O, |s, (x, y)| s.add(x.conj().mul(*y)));
        }
    }
    let eig = eigenvalues(&mut g, n)?;
    let top = eig.iter().fold(0.0f64, |m, x| m.max(*x)).sqrt();
    let low = eig.iter().fold(f64::INFINITY, |m, x| m.min(*x)).max(0.0).sqrt();
    let mut aw = Dw::ZERO;
    for i in 0..rows.len() {
        aw = aw.add((0..m).fold(Z::O, |s, j| s.add(a[j][i].mul(sw[j]))).sq());
    }
    let got = aw.to_f64().sqrt();
    // (n^1.5 times rounding level is what the pack allows itself; SPEC.md, "The weights")
    let allowed = low * (1.0 + 1e-9) + 8.0 * (n as f64).powf(1.5) * 2.0 * U * top;
    let allowed = if low <= 4.0 * n as f64 * U * top { allowed + 3.0 * (n as f64).sqrt() * low } else { allowed };
    if !(got <= allowed) {
        return Err(format!("||A w|| = {got:e}, but the smallest singular value is {low:e} (largest {top:e}), all times 2^{big}"));
    }
    Ok(())
}

/// Eigenvalues of a Hermitian matrix: two-sided rotations, each making one entry zero (Demmel and Veselic, LAPACK Working
/// Note 15, algorithm 3.1, there for real matrices; here the phase of the entry is taken out first).
fn eigenvalues(g: &mut [Z], n: usize) -> Result<Vec<f64>, String> {
    let total = g.iter().fold(0.0, |s: f64, x| s.hypot(x.abs()));
    if total.is_nan() {
        return Err("NaN in the matrix".into());
    }
    for _ in 0..80 {
        let mut off = 0.0f64;
        for p in 0..n {
            for q in p + 1..n {
                let h = g[p * n + q];
                let c = h.abs();
                off = off.hypot(c);
                if c <= 1e-34 * total || c == 0.0 {
                    continue;
                }
                let c = h.sq().sqrt();
                let ph = h.real(Dw::ONE.div(c));
                let tau = g[q * n + q].re.sub(g[p * n + p].re).div(c.mul_f64(2.0));
                let root = tau.sqr().add(Dw::ONE).sqrt();
                let t = if tau.to_f64() >= 0.0 { Dw::ONE.div(tau.add(root)) } else { Dw::ONE.div(tau.sub(root)) };
                let co = Dw::ONE.div(t.sqr().add(Dw::ONE).sqrt());
                let s = ph.real(t.mul(co));
                // columns p, q times [co, s; -conj(s), co], rows times its conjugate transpose
                for i in 0..n {
                    let (x, y) = (g[i * n + p], g[i * n + q]);
                    g[i * n + p] = x.real(co).sub(y.mul(s.conj()));
                    g[i * n + q] = x.mul(s).add(y.real(co));
                }
                for i in 0..n {
                    let (x, y) = (g[p * n + i], g[q * n + i]);
                    g[p * n + i] = x.real(co).sub(y.mul(s));
                    g[q * n + i] = x.mul(s.conj()).add(y.real(co));
                }
            }
        }
        if off <= 1e-31 * total {
            return Ok((0..n).map(|i| g[i * n + i].re.to_f64()).collect());
        }
    }
    Err("the checker's eigenvalues don't settle".into())
}

/// A pole or a zero: points[support] + offset.
#[derive(Clone, Copy, Debug)]
pub struct RootReport {
    pub value: P,
    pub support: usize,
    pub offset: P,
    pub radius: f64,
    pub isolated: bool,
    /// for poles
    pub residue: Option<P>,
}

/// One entry: support point k, offset and radius in the scaled unit, the radius as reported, the flag.
#[derive(Clone, Copy)]
struct Entry {
    k: usize,
    off: Z,
    radius: f64,
    raw: f64,
    isolated: bool,
}

/// x 2^e, x in [1, 2) or 0 or infinite: products of many numbers
#[derive(Clone, Copy)]
struct Product(f64, i64);

impl Product {
    fn times(self, x: f64) -> Product {
        let y = self.0 * x;
        let k = log2(y);
        Product(shift(y, -k), self.1 + k as i64)
    }
    fn over(self, x: f64) -> Product {
        // (a divisor that isn't positive: nothing is known, infinite)
        if x > 0.0 {
            let k = log2(x);
            let p = self.times(1.0 / shift(x, -k));
            Product(p.0, p.1 - k as i64)
        } else {
            Product(f64::INFINITY, 0)
        }
    }
    fn value(self, e: i32) -> f64 {
        shift(self.0, (self.1 + e as i64).clamp(-5000, 5000) as i32)
    }
    fn log2(self) -> f64 {
        self.0.log2() + self.1 as f64
    }
}

/// The flags: an isolated disc is finite and meets no other; one that isn't said to be isolated has a reason.
fn flags(z: &[Z], list: &[Entry]) -> Result<(), String> {
    for (i, a) in list.iter().enumerate() {
        if a.raw.is_nan() || a.raw < 0.0 {
            return Err(format!("radius {i} is {}", a.raw));
        }
        if a.isolated && !a.raw.is_finite() {
            return Err(format!("disc {i} is infinite and isolated"));
        }
        let mut reason = !a.raw.is_finite();
        for (j, b) in list.iter().enumerate() {
            if j != i {
                let (d, near) = (z[a.k].sub(z[b.k]), a.off.sub(b.off));
                let (gap, sum) = (d.add(near).abs(), a.radius + b.radius);
                if a.isolated && !(gap > sum) {
                    return Err(format!("discs {i} and {j} meet"));
                }
                reason |= gap - 20.0 * U * (d.abs() + a.off.abs() + b.off.abs()) <= sum * (1.0 + 1e-9);
            }
        }
        if !a.isolated && !reason {
            return Err(format!("disc {i} meets no other, but isn't called isolated"));
        }
    }
    Ok(())
}

/// An exact root z[k] + off: known to `radius`, about 1e-30 of its size; `stray`: how far rounding in binary64 moves it.
struct Exact {
    k: usize,
    off: Z,
    radius: f64,
    stray: f64,
}

/// All zeros of sum c_j / (x - z_j) in double-double, by simultaneous Newton steps (Ehrlich, Aberth) that begin at the list
/// given, or if that fails beside the points, and Gerschgorin's discs about them (SPEC.md, "Discs", with the rounding errors of double-double). Some only if
/// these discs are all apart, so that each holds one root: then nothing depends on the list or on the steps any more.
fn solve(z: &[Z], c: &[Z], list: &[Entry], lead: Z) -> Option<Vec<Exact>> {
    // (time; the tests that don't need the exact roots remain)
    if list.len() > 64 {
        return None;
    }
    let from_list = solve_from(z, c, list.iter().map(|r| (r.k, r.off)).collect(), lead);
    from_list.or_else(|| solve_from(z, c, beside(z, c, list.len()), lead))
}

/// n starting values beside the points.
fn beside(z: &[Z], c: &[Z], n: usize) -> Vec<(usize, Z)> {
        // Beside z_k, were the rest of the sum constant there: c_k / off + sum over j != k of c_j / (z_k - z_j) = 0. But no
        // further than half way to the next point. All points but the one where that is furthest.
        let m = z.len();
        let mut p: Vec<(usize, Z)> = (0..m)
            .map(|k| {
                let others = || (0..m).filter(|&j| j != k);
                let rest = others().fold(Z::O, |s, j| s.add(c[j].div(z[k].sub(z[j]))));
                let near = others().map(|j| z[k].sub(z[j]).abs()).fold(f64::INFINITY, f64::min);
                let off = Z::O.sub(c[k].div(rest));
                let a = off.abs();
                // (turned a little: real values would stay real)
                let off = if a < 0.5 * near { off } else { Z::of((0.5 * near, 0.0)) };
                (k, off.mul(Z::of((1.0, 0.01 * (k + 1) as f64))))
            })
            .collect();
        p.sort_by(|a, b| a.1.abs().total_cmp(&b.1.abs()));
        p.truncate(n);
        p
}

/// At x = z_k + off: s = off sum c_j / (x - z_j), s1 = -off^2 times the derivative of the sum, the moduli in s, and
/// the sum of 1 / (x - z_j), j != k.
fn around(z: &[Z], c: &[Z], k: usize, off: Z) -> (Z, Z, f64, Z) {
        let (mut s, mut s1, mut a, mut e) = (c[k], c[k], c[k].abs(), Z::O);
        for j in (0..z.len()).filter(|&j| j != k) {
            let r = Z::of((1.0, 0.0)).div(z[k].sub(z[j]).add(off));
            let q = off.mul(r);
            let t = c[j].mul(q);
            s = s.add(t);
            s1 = s1.add(t.mul(q));
            a += t.abs();
            e = e.add(r);
        }
        (s, s1, a, e)
}

/// The simultaneous Newton steps, from the values given; which of them have settled.
fn steps(z: &[Z], c: &[Z], p: &mut [(usize, Z)]) -> Vec<bool> {
    let (m, n) = (z.len(), p.len());
    let at = |k: usize, off: Z| around(z, c, k, off);
    // (equal values would push each other away with infinite force)
    for i in 0..n {
        while (0..i).any(|j| z[p[i].0].sub(z[p[j].0]).add(p[i].1.sub(p[j].1)).abs() == 0.0) {
            p[i].1 = p[i].1.mul(Z::of((1.0 + 1e-9 * (i + 1) as f64, 1e-9)));
        }
    }
    let mut done = vec![false; n];
    for _ in 0..200 {
        for i in 0..n {
            if done[i] {
                continue;
            }
            let (k, off) = p[i];
            let (s, s1, a, e) = at(k, off);
            if s.abs() <= 1e-30 * a {
                done[i] = true;
                continue;
            }
            let mut others = Z::O;
            for (j, o) in p.iter().enumerate() {
                if j != i {
                    others = others.add(Z::of((1.0, 0.0)).div(z[k].sub(z[o.0]).add(off.sub(o.1))));
                }
            }
            // 1 / (P' / P - sum 1 / (p - p_j)), P the sum times all x - z_j
            // (in this order: s off can underflow)
            let low = s.sub(s1).add(off.mul(e.sub(others)).mul(s));
            let step = s.div(low).mul(off);
            if !step.abs().is_finite() {
                return done;
            }
            let new = off.sub(step);
            done[i] = step.abs() <= 1e-29 * new.abs();
            // (seen from the nearest point)
            let near = (0..m).min_by(|&a, &b| z[k].sub(z[a]).add(new).abs().total_cmp(&z[k].sub(z[b]).add(new).abs())).unwrap_or(k);
            p[i] = if near == k { (k, new) } else { (near, z[k].sub(z[near]).add(new)) };
        }
        if done.iter().all(|d| *d) {
            break;
        }
    }
    done
}

/// How far rounding in binary64 moves the root z_k + off, s1 and a from `around`.
fn strays(m: usize, off: Z, s1: Z, a: f64) -> f64 {
    8.0 * (m as f64 + 30.0) * U * a / s1.abs() * off.abs()
}

/// Exact roots that rounding hardly moves (by less than 1e-9 of the distance to the next one found and to the nearest
/// point) and that are in no entry's neighbourhood: a list must not leave them out, whatever its discs and however many
/// roots are at infinity. Each is proved on its own: P = the sum times all x - z_j has a root within n |P / P'| of any x.
fn left_out(z: &[Z], c: &[Z], list: &[Entry]) -> Option<String> {
    let (m, n) = (z.len(), z.len() - 1);
    if n > 64 {
        return None;
    }
    let mut first: Vec<(usize, Z)> = list.iter().map(|r| (r.k, r.off)).collect();
    first.extend(beside(z, c, n - list.len()));
    for mut p in [first, beside(z, c, n)] {
        let done = steps(z, c, &mut p);
        for i in (0..n).filter(|&i| done[i]) {
            let (k, off) = p[i];
            let (s, s1, a, e) = around(z, c, k, off);
            // off P' / P times s = s - s1 + s off e
            let disc = n as f64 * off.abs() * ((s.abs() + 1e-30 * m as f64 * a) / (s.sub(s1).abs() - s.abs() * (off.abs() * e.abs())));
            // (below that numbers lose their second half)
            if a < 1e-250 || off.abs() < 1e-250 {
                continue;
            }
            let stray = strays(m, off, s1, a);
            let next = (0..n).filter(|&j| j != i).map(|j| z[k].sub(z[p[j].0]).add(off.sub(p[j].1)).abs()).fold(off.abs(), f64::min);
            let near = list.iter().map(|r| z[k].sub(z[r.k]).add(off.sub(r.off)).abs()).fold(f64::INFINITY, f64::min);
            if disc >= 0.0 && disc <= stray && stray <= 1e-9 * next && near > 1000.0 * stray {
                return Some(format!("a root is left out: {:e} from point {k}, determined to {stray:e}, the nearest entry {near:e} away", off.abs()));
            }
        }
    }
    None
}

/// `solve` from these values.
fn solve_from(z: &[Z], c: &[Z], mut p: Vec<(usize, Z)>, lead: Z) -> Option<Vec<Exact>> {
    let (m, n) = (z.len(), p.len());
    let done = steps(z, c, &mut p);
    let at = |k: usize, off: Z| around(z, c, k, off);
    let all: f64 = c.iter().map(|c| c.abs()).sum();
    if !done.iter().all(|d| *d) || !(1e-28 * m as f64 * all < lead.abs()) {
        return None;
    }
    let mut out = Vec::new();
    for (i, &(k, off)) in p.iter().enumerate() {
        let (s, s1, a, _) = at(k, off);
        let mut w = Product(n as f64 * (s.abs() + 1e-30 * m as f64 * a), 0).over(lead.abs() * 0.99);
        for j in (0..m).filter(|&j| j != k) {
            w = w.times(z[k].sub(z[j]).add(off).abs() * (1.0 + 1e-10));
        }
        for (_, o) in p.iter().enumerate().filter(|(j, _)| *j != i) {
            let (d, near) = (z[k].sub(z[o.0]), off.sub(o.1));
            w = w.over(d.add(near).abs() - 1e-30 * (d.abs() + off.abs() + o.1.abs()));
        }
        out.push(Exact { k, off, radius: w.value(0) * (1.0 + 1e-9), stray: strays(m, off, s1, a) });
    }
    let apart = |a: &Exact, b: &Exact| z[a.k].sub(z[b.k]).add(a.off.sub(b.off)).abs() > 2.0 * (a.radius + b.radius);
    (0..n).all(|i| (0..i).all(|j| apart(&out[i], &out[j]))).then_some(out)
}

/// The list holds the finite roots of g = sum c_j / (x - z_j), c_j != 0, z, c and offsets scaled: how many; each one a
/// root up to rounding; its radius the one of SPEC.md's formula, neither smaller nor larger; the exact root in the disc
/// where it is isolated; and all of them together: against the exact roots if `solve` finds them, else the product of
/// (x - root) against the sum at points far away, near every support point and near every root. `fuzz`: the pack's allowance for the error of the c_j.
fn roots(z: &[Z], c: &[Z], list: &[Entry], at_infinity: usize, fuzz: f64, ez: i32) -> Result<(), String> {
    let m = z.len();
    if list.len() + at_infinity + 1 != m {
        return Err(format!("{} roots and {at_infinity} at infinity for {m} points", list.len()));
    }
    if m == 1 {
        return Ok(());
    }
    // the moments sum c_j ((z_j - middle) / rho)^i, the middle of the smallest box around the points
    let part = |g: fn(&Z) -> Dw| {
        let (lo, hi) = z.iter().map(|z| g(z).to_f64()).fold((f64::INFINITY, f64::NEG_INFINITY), |(l, h), x| (l.min(x), h.max(x)));
        0.5 * lo + 0.5 * hi
    };
    let mid = Z::of((part(|z| z.re), part(|z| z.im)));
    let rho = z.iter().fold(0.0f64, |r, z| r.max(z.sub(mid).abs()));
    let mut power: Vec<Z> = c.to_vec();
    let mut lower = Vec::new();
    let (mut lead, mut lead_err) = (Z::O, 0.0);
    for i in 0..=at_infinity {
        lead = power.iter().fold(Z::O, |s, x| s.add(*x));
        let abs: f64 = power.iter().map(|x| x.abs()).sum();
        lead_err = (m as f64 + 8.0 * (i + 1) as f64 + fuzz) * U * abs;
        if i < at_infinity {
            if !(lead.abs() <= 2.0 * lead_err) {
                return Err(format!("a root at infinity, but moment {i} is {:e} of {abs:e}", lead.abs()));
            }
            lower.push(lead.abs().max(U * abs));
            for (p, z) in power.iter_mut().zip(z) {
                *p = p.mul(z.sub(mid)).real(Dw::ONE.div(Dw::from_f64(rho)));
            }
        }
    }
    if list.is_empty() {
        return Ok(());
    }
    if !(lead.abs() > 0.0) {
        return Err(format!("moment {at_infinity} is 0: one more root is at infinity"));
    }

    let n = list.len();
    let gap = |a: &Entry, b: &Entry| z[a.k].sub(z[b.k]).add(a.off.sub(b.off)).abs();
    let exact = if at_infinity == 0 { solve(z, c, list, lead) } else { None };
    if let Some(what) = left_out(z, c, list) {
        return Err(what);
    }
    // how far each root can be from an exact one, judged from the list itself
    let mut stray = Vec::new();
    for (i, r) in list.iter().enumerate() {
        let (k, off) = (r.k, r.off);
        // (the sum times off, its derivative times -off^2, and the moduli)
        let at = |off: Z| {
            let (mut s, mut s1, mut a) = (c[k], c[k], c[k].abs());
            for j in 0..m {
                if j != k {
                    let q = off.div(z[k].sub(z[j]).add(off));
                    let t = c[j].mul(q);
                    s = s.add(t);
                    s1 = s1.add(t.mul(q));
                    a += t.abs();
                }
            }
            (s, s1, a)
        };
        if off.abs() == 0.0 {
            return Err(format!("root {i} is a support point"));
        }
        if let Some(j) = (0..m).find(|&j| z[k].sub(z[j]).add(off).abs() < off.abs() * (1.0 - 1e-12)) {
            return Err(format!("root {i}: support point {j} is nearer than {k}"));
        }
        let (s, _, a) = at(off);
        if !(s.abs() <= 8.0 * (m as f64 + 20.0) * U * a) {
            return Err(format!("root {i} is none: {:e} of {a:e} is left", s.abs()));
        }
        // the radius n |W| with the rounding errors that SPEC.md adds: the least and the largest the formula can give
        let err = (m as f64 + 24.0 + fuzz) * U * a + 1e-300;
        let mut nodes = Product(n as f64, 0);
        for j in (0..m).filter(|&j| j != k) {
            nodes = nodes.times(z[k].sub(z[j]).add(off).abs());
        }
        for _ in 0..at_infinity {
            nodes = nodes.over(rho);
        }
        let mut least = nodes.times(err.max(s.abs())).over(lead.abs());
        let mut most = nodes.times(s.abs() + 2.0 * err).over(lead.abs() - 2.0 * lead_err);
        for (j, o) in list.iter().enumerate() {
            if j != i {
                let d = gap(r, o);
                let round = if r.k == o.k { 2.0 * U * d } else { 6.0 * U * (z[r.k].sub(z[o.k]).abs() + r.off.abs() + o.off.abs()) };
                least = least.over(d);
                most = most.over(d - 2.0 * round);
            }
        }
        let (least, most) = (least.value(ez), most.value(ez));
        if !(r.raw >= least * (1.0 - 1e-9) - 1e-322 && r.raw <= most * (1.0 + 1e-9) + 1e-322) {
            return Err(format!("radius {i} is {:e}, by the formula between {least:e} and {most:e}", r.raw));
        }
        // the exact root, if not all are known (with roots at infinity the disc is for other weights)
        if r.isolated && at_infinity == 0 && exact.is_none() {
            let mut x = off;
            for _ in 0..4 {
                let (s, s1, _) = at(x);
                x = x.add(x.mul(s.div(s1)));
            }
            if !(x.sub(off).abs() <= r.radius * (1.0 + 1e-12)) {
                return Err(format!("root {i}: the exact one is {:e} away, outside its disc {:e}", x.sub(off).abs(), r.radius));
            }
        }
        // If the true roots lie about as the list says, |lead| prod |p_i - q_l| <= the rest of the sum: with the mu
        // nearest of them at about one distance, that distance is at most (rest / product of the others)^(1 / mu).
        let rest = nodes.times((s.abs() + 2.0 * err) / n as f64).over(lead.abs()).log2();
        let mut far: Vec<f64> = (0..n).filter(|&j| j != i).map(|j| gap(r, &list[j]).log2()).collect();
        far.sort_by(|a, b| b.total_cmp(a));
        let (mut sum, mut best) = (0.0, f64::INFINITY);
        for (l, mu) in (1..=n).rev().enumerate() {
            best = best.min((rest - sum) / mu as f64);
            sum += far.get(l).copied().unwrap_or(0.0);
        }
        stray.push(4.0 * best.exp2());
    }

    // (approximations of a multiple root lie apart by some part of the distance they stray, never by nothing)
    for i in 0..n {
        if let Some(j) = (0..n).find(|&j| j != i && gap(&list[i], &list[j]) <= 1e-12 * stray[i].min(stray[j]).min(list[i].off.abs())) {
            return Err(format!("entries {i} and {j} are the same root: {:e} apart, each {:e} and {:e} from one", gap(&list[i], &list[j]), stray[i], stray[j]));
        }
    }

    // Where discs meet, their union holds as many exact roots as listed ones, and that is all that is said of it. How far
    // from each root the union reaches:
    let mut group: Vec<usize> = (0..n).collect();
    for i in 0..n {
        for j in 0..i {
            if group[i] != group[j] && !(gap(&list[i], &list[j]) > (list[i].radius + list[j].radius) * (1.0 + 1e-9)) {
                let (a, b) = (group[i], group[j]);
                group.iter_mut().filter(|g| **g == a).for_each(|g| *g = b);
            }
        }
    }
    let reach: Vec<f64> = (0..n)
        .map(|i| (0..n).filter(|&j| j != i && group[j] == group[i]).map(|j| gap(&list[i], &list[j]) + list[j].radius).fold(stray[i], f64::max))
        .collect();

    if let Some(exact) = &exact {
        let away = |i: usize, e: &Exact| z[list[i].k].sub(z[e.k]).add(list[i].off.sub(e.off)).abs();
        // SPEC.md, "Discs", word for word: each union of discs that meet holds as many roots as it has discs
        for g in 0..n {
            let own: Vec<usize> = (0..n).filter(|&i| group[i] == g).collect();
            let held = exact.iter().filter(|e| own.iter().any(|&i| away(i, e) <= list[i].radius * (1.0 + 1e-12) + e.radius)).count();
            if held < own.len() || (own.len() == 1 && list[own[0]].isolated && held > 1) {
                return Err(format!("the discs of {own:?} hold {held} roots"));
            }
        }
        // A union with a root that isn't determined at all can hold everything. But where rounding hardly moves a root and
        // the next one is far away, two entries are one root listed twice, whatever the radii: within 1000 times the
        // distance that rounding moves it, a millionth of that to the next root at most.
        for (l, e) in exact.iter().enumerate() {
            let next = (0..n).filter(|&j| j != l).map(|j| z[e.k].sub(z[exact[j].k]).add(e.off.sub(exact[j].off)).abs()).fold(e.off.abs(), f64::min);
            let here = (0..n).filter(|&i| away(i, e) <= 1000.0 * e.stray).count();
            if e.stray <= 1e-9 * next && here > 1 {
                return Err(format!("a root is listed twice: {:e} from point {}, determined to {:e}", e.off.abs(), e.k, e.stray));
            }
        }
    }
    // (SPEC.md, "Polishing": two values this near to each other are never returned)
    for i in 0..n {
        for j in 0..i {
            let (a, b) = (&list[i], &list[j]);
            let r = a.radius.min(b.radius);
            if r.is_finite() && gap(a, b) < 0.9e-9 * r && gap(a, b) < 0.9e-3 * a.off.abs().min(b.off.abs()) {
                return Err(format!("entries {i} and {j} are {:e} apart, with discs of {:e} and {:e}", gap(a, b), a.radius, b.radius));
            }
        }
    }
    // With the exact roots nothing is left to ask. The products below judge without them; they can refuse a right list whose
    // roots rounding moves by more than their size.
    if exact.is_some() {
        return Ok(());
    }

    // g(x) prod (x - z_j) = lead prod (x - p_i) + what the moments taken as 0 add, at x = z_k + o: the quotient v = 1
    // up to the errors of the roots. Where a root far away or `lead` isn't determined, v at two points can still be
    // compared: such an error is nearly the same in both.
    struct Seen {
        k: usize,
        o: Z,
        v: W,
        /// the tolerance for all but the roots' errors; with these
        own: f64,
        tol: f64,
    }
    let from = |k: usize, o: Z, j: usize| z[k].sub(z[j]).add(o);
    let past = |k: usize, o: Z, i: usize| z[k].sub(z[list[i].k]).add(o.sub(list[i].off));
    let look = |k: usize, o: Z, far: f64, stray: &[f64]| -> Option<Seen> {
        let (mut d, mut ad) = (Z::O, 0.0);
        for j in 0..m {
            let q = c[j].div(from(k, o, j));
            d = d.add(q);
            ad += q.abs();
        }
        let mut own = 1e-13 * (m as f64) * (1.0 + ad / d.abs()) + 1e-12;
        for (i, l) in lower.iter().enumerate() {
            own += 10.0 * l / lead.abs() * (far / rho + 1.0).powi((at_infinity - i) as i32) * m as f64;
        }
        let (mut v, mut tol) = (wide(d.div(lead)), own + lead_err / lead.abs());
        for j in 0..m {
            v = times(v, wide(from(k, o, j)));
            if j < n {
                let e = past(k, o, j);
                tol += 2.0 * stray[j] / e.abs();
                v = times(v, wide(Z::of((1.0, 0.0)).div(e)));
            } else if j + 1 < m {
                v = times(v, wide(Z::of((1.0 / rho, 0.0))));
            }
        }
        // (a point that is a support point or a root: nothing)
        (!own.is_nan() && !tol.is_nan() && v.0.abs().is_finite()).then_some(Seen { k, o, v, own, tol })
    };
    let turn = |r: f64, t: usize| {
        let phi = 0.7 + 1.234 * t as f64;
        Z::of((r * phi.cos(), r * phi.sin()))
    };
    let single = |o: Z| Z::of((o.re.to_f64(), o.im.to_f64()));
    let mut seen = Vec::new();
    for (s, f) in [1.7, 0.83, 2.9, 0.41, 5.3].into_iter().enumerate() {
        seen.push(look(0, single(mid.add(turn(rho * f, s)).sub(z[0])), rho * f, &stray));
    }
    if at_infinity == 0 {
        for k in 0..m {
            let near = (0..m).filter(|&j| j != k).map(|j| z[k].sub(z[j]).abs()).fold(f64::INFINITY, f64::min);
            seen.push(look(k, turn(0.4 * near, k), rho, &reach));
        }
        for (i, r) in list.iter().enumerate() {
            seen.push(look(r.k, single(r.off.add(turn(0.3 * r.off.abs(), i))), rho, &reach));
        }
    }
    // (how many of the five far away there are, and with those near a support point)
    let count = |n: usize| seen.iter().take(n).flatten().count();
    let (far_ones, beside) = (count(5), count(5 + m));
    let seen: Vec<Seen> = seen.into_iter().flatten().collect();
    let test = |v: W, tol: f64| {
        let miss = if v.1 < 900 { v.0.pow2(v.1).sub(Z::of((1.0, 0.0))).abs() } else { f64::INFINITY };
        if tol < 0.5 {
            if !(miss <= tol) {
                return Err(format!("the roots are not all roots: product {:e} {:e} 2^{}, allowed {tol:e}", v.0.re.to_f64(), v.0.im.to_f64(), v.1));
            }
        }
        Ok(())
    };
    let first = seen.iter().enumerate().min_by(|a, b| a.1.own.total_cmp(&b.1.own)).map(|a| a.0);
    for (i, s) in seen.iter().enumerate() {
        test(s.v, s.tol)?;
        if let Some(b) = first.filter(|&b| b != i) {
            let (b, b_far) = (&seen[b], b < far_ones);
            let apart = z[s.k].sub(z[b.k]).add(s.o.sub(b.o)).abs();
            let mut tol = s.own + b.own;
            let stray = if i < far_ones && b_far { &stray } else { &reach };
            for i in 0..n {
                let (p, q) = (past(s.k, s.o, i).abs(), past(b.k, b.o, i).abs());
                // (from inside the reach of a root the two points can look quite different)
                tol += if 2.0 * stray[i] < p.min(q) { 4.0 * stray[i] * (apart / p / q) } else { f64::INFINITY };
            }
            test(over(s.v, b.v), tol)?;
        }
    }
    // Some roots are hardly determined (their discs hold each other), and the tolerances above grow with that until
    // they say nothing. Far away, and near support points outside those discs, the product must be right to a factor of
    // 16 all the same, and from one point to another, where `lead` plays no part, to a factor of 2; unless the sum itself
    // cancels there.
    let factor = |x: W, most: f64| (1.0 / most..most).contains(&shift(x.0.abs(), x.1.clamp(-1000, 1000)));
    let outside = |s: &Seen| (0..n).all(|i| 2.0 * reach[i] < past(s.k, s.o, i).abs());
    let calm: Vec<&Seen> = seen[..beside].iter().enumerate().filter(|(i, s)| s.own < 0.1 && (*i < far_ones || outside(s))).map(|s| s.1).collect();
    // Nowhere: moments that are nearly 0 are most of the sum. Taken as 0, the list is for other weights, and only the
    // checks of each root and its disc are left; not taken so, they change `lead`, not what is compared from point to point.
    let calm = if calm.is_empty() && at_infinity == 0 { seen[..far_ones].iter().collect() } else { calm };
    let Some(a) = calm.first() else {
        return if at_infinity > 0 { Ok(()) } else { Err("the roots together can't be judged".into()) };
    };
    if (lead_err < 0.1 * lead.abs() && a.own < 0.1 && !factor(a.v, 16.0)) || !calm.iter().all(|b| factor(over(b.v, a.v), 2.0)) {
        return Err("the roots together are far off".into());
    }
    Ok(())
}

struct Scaled {
    z: Vec<Z>,
    f: Vec<Z>,
    /// values and weights as they are, any size
    fw: Vec<W>,
    ww: Vec<W>,
    ez: i32,
    ef: i32,
}

fn scaled(points: &[P], values: &[P], weights: &[P]) -> Result<Scaled, String> {
    if points.is_empty() || values.len() != points.len() || weights.len() != points.len() {
        return Err("lengths differ".into());
    }
    finite(points, "point")?;
    finite(values, "value")?;
    finite(weights, "weight")?;
    if let Some(i) = weights.iter().position(|w| *w == (0.0, 0.0)) {
        return Err(format!("weight {i} is 0"));
    }
    let (ez, ef) = (size(points), size(values));
    let up = |p: &[P], e: i32| shifted(p, -e).into_iter().map(Z::of).collect::<Vec<Z>>();
    let any = |p: &[P]| p.iter().map(|p| wide_of(*p)).collect::<Vec<W>>();
    Ok(Scaled { z: up(points, ez), f: up(values, ef), fw: any(values), ww: any(weights), ez, ef })
}

/// The coefficients times a power of 2, the largest about 1. Where they differ by more than 2^900 the pack gives an
/// error, so there is no list to check.
fn level(c: &[W]) -> Result<Vec<Z>, String> {
    let (low, top) = c.iter().fold((i32::MAX, i32::MIN), |(l, t), c| (l.min(c.1), t.max(c.1)));
    if top - low > 902 {
        return Err("the coefficients differ too much in size for a list of roots".into());
    }
    Ok(c.iter().map(|c| c.0.pow2(c.1 - top)).collect())
}

fn unpack(s: &Scaled, list: &[RootReport]) -> Result<Vec<Entry>, String> {
    let mut out = Vec::new();
    for (i, r) in list.iter().enumerate() {
        if r.support >= s.z.len() {
            return Err(format!("root {i}: no support point {}", r.support));
        }
        finite(&[r.offset], "offset")?;
        let off = Z::of(shifted(&[r.offset], -s.ez)[0]);
        let x = s.z[r.support].add(off);
        if r.value.0.is_nan() || r.value.1.is_nan() {
            return Err(format!("root {i} is NaN"));
        }
        // (an offset or value that lost digits below 1e-308 is off by at most 2^-1074)
        if !same(r.value, x, s.ez, 4.0 * U * x.abs()) {
            return Err(format!("root {i}: the value is not support point + offset"));
        }
        out.push(Entry { k: r.support, off, radius: shift(r.radius, -s.ez), raw: r.radius, isolated: r.isolated });
    }
    if list.windows(2).any(|p| p[0].value.0 > p[1].value.0 || (p[0].value.0 == p[1].value.0 && p[0].value.1 > p[1].value.1)) {
        return Err("the list is not sorted".into());
    }
    flags(&s.z, &out)?;
    Ok(out)
}

/// The poles of r and their residues.
pub fn check_poles(points: &[P], values: &[P], weights: &[P], list: &[RootReport], at_infinity: usize) -> Result<(), String> {
    let s = scaled(points, values, weights)?;
    let l = unpack(&s, list)?;
    let w = level(&s.ww)?;
    roots(&s.z, &w, &l, at_infinity, 0.0, s.ez)?;
    let m = s.z.len();
    let mut sum: Vec<(Z, Z, f64)> = Vec::new();
    for (i, (p, rep)) in l.iter().zip(list).enumerate() {
        let Some(res) = rep.residue else {
            return Err(format!("pole {i} has no residue"));
        };
        if res.0.is_nan() || res.1.is_nan() {
            return Err(format!("residue {i} is NaN"));
        }
        let k = p.k;
        let differ: Vec<W> = (0..m).map(|j| total(&[s.fw[j], (Z::O.sub(s.fw[k].0), s.fw[k].1)])).collect();
        // n(p) / d'(p) = r 2^e, times 2^ez still; an estimate of its rounding error, and how much of d' is rounding
        let at = |off: Z| {
            let o = wide(off);
            let (mut n, mut d, mut d1) = (Vec::new(), vec![s.ww[k]], vec![s.ww[k]]);
            for j in (0..m).filter(|&j| j != k) {
                let q = times(o, wide(Z::of((1.0, 0.0)).div(s.z[k].sub(s.z[j]).add(off))));
                let t = times(s.ww[j], q);
                n.push(times(t, differ[j]));
                d.push(t);
                d1.push(times(t, q));
            }
            let size = |t: &[W]| total(&t.iter().map(|t| (Z::of((t.0.abs(), 0.0)), t.1)).collect::<Vec<W>>());
            let (an, a1) = (size(&n), size(&d1));
            let (n, d, d1) = (total(&n), total(&d), total(&d1));
            if d1.0.abs() == 0.0 {
                return None;
            }
            let ratio = |a: W| (a.0.div(d1.0), a.1 - d1.1);
            let ill = ratio(a1);
            let ill = shift(ill.0.abs(), ill.1);
            let (r, a) = (ratio(times(o, n)), ratio(times(o, an)));
            let e = r.1.max(a.1);
            let r = (Z::O.sub(r.0.pow2(r.1 - e)), e);
            let newton = ratio(times(o, d));
            Some((r, shift(a.0.abs(), a.1 - e) + r.0.abs() * ill, ill, newton.0.pow2(newton.1)))
        };
        let units = 8.0 * (m as f64 + 30.0) * U;
        let here = at(p.off);
        if !p.isolated {
            // no true value to compare with: the formula at the pole as given, where its denominator has any digits
            if let Some((r, a, ill, _)) = here {
                if units * ill < 0.1 && !same(res, r.0, r.1 + s.ez, 2.0 * units * a) {
                    return Err(format!("residue {i} is not the formula's"));
                }
            }
            sum.push((p.off, Z::O, f64::INFINITY));
            continue;
        }
        let Some((r0, a0, ill, _)) = here else {
            return Err(format!("pole {i} is isolated, but not simple"));
        };
        // (a pole far away beside others at infinity: the denominator is all rounding error, and can come out as 0)
        if units * ill >= 0.1 && (res.0.is_infinite() || res.1.is_infinite()) {
            sum.push((p.off, Z::O, f64::INFINITY));
            continue;
        }
        // and at the exact pole, after Newton steps
        let mut x = p.off;
        for _ in 0..4 {
            x = match at(x) {
                Some(t) => x.add(t.3),
                None => return Err(format!("pole {i}: no exact pole near")),
            };
        }
        let Some((r1, ..)) = at(x) else {
            return Err(format!("pole {i}: no exact pole near"));
        };
        let moved = total(&[r1, (Z::O.sub(r0.0), r0.1)]);
        let tol = 4.0 * shift(moved.0.abs(), moved.1 - r1.1) + shift(units * a0, r0.1 - r1.1) + 100.0 * U * r1.0.abs();
        if !same(res, r1.0, r1.1 + s.ez, tol) {
            return Err(format!("residue {i} is {res:?}, not ({:e}, {:e}) 2^{}, allowed {tol:e}", r1.0.re.to_f64(), r1.0.im.to_f64(), r1.1 + s.ez));
        }
        let e = r1.1 - s.ef;
        let known = res.0.is_finite() && res.1.is_finite();
        sum.push((p.off, r1.0.pow2(e), if known { shift(tol, e) } else { f64::INFINITY }));
    }
    // r(x) = r(infinity) + sum res / (x - p)
    if at_infinity == 0 && sum.iter().all(|s| s.2.is_finite()) {
        let (n, d) = (0..m).fold((Z::O, Z::O), |(n, d), j| (n.add(w[j].mul(s.f[j])), d.add(w[j])));
        let (a, ad): (f64, f64) = (0..m).fold((0.0, 0.0), |(a, b), j| (a + w[j].abs() * s.f[j].abs(), b + w[j].abs()));
        for t in 0..4 {
            let phi = 0.3 + 1.7 * t as f64;
            let x = s.z[t % m].add(Z::of((0.37 * phi.cos(), 0.37 * phi.sin())));
            let Some((want, slack, _)) = value(x, &s.z, &s.f, &w) else { continue };
            let mut v = n.div(d);
            let mut tol = slack + 1e-13 * (a + v.abs() * ad) / d.abs();
            for ((off, res, e), l) in sum.iter().zip(&l) {
                let g = x.sub(s.z[l.k]).sub(*off);
                v = v.add(res.div(g));
                tol += (e + 1e-14 * res.abs()) / g.abs() + 4.0 * res.abs() * l.radius / g.abs() / g.abs();
            }
            if !(v.sub(want).abs() <= tol) {
                return Err(format!("the partial fractions miss r by {:e}, allowed {tol:e}", v.sub(want).abs()));
            }
        }
    }
    Ok(())
}

/// The zeros of r's form: support points with value 0, and the roots of sum w_j f_j / (x - z_j).
pub fn check_zeros(points: &[P], values: &[P], weights: &[P], list: &[RootReport], at_infinity: usize) -> Result<(), String> {
    let s = scaled(points, values, weights)?;
    let l = unpack(&s, list)?;
    let zero: Vec<usize> = (0..s.z.len()).filter(|&j| values[j] == (0.0, 0.0)).collect();
    if zero.len() == s.z.len() {
        return if list.is_empty() && at_infinity == 0 { Ok(()) } else { Err("the zero function has no list of zeros".into()) };
    }
    let mut rest = Vec::new();
    let mut seen = Vec::new();
    let index: Vec<usize> = (0..s.z.len()).filter(|j| !zero.contains(j)).collect();
    for r in l {
        if zero.contains(&r.k) {
            if r.off.abs() != 0.0 || r.raw != 0.0 || seen.contains(&r.k) {
                return Err(format!("support point {} is a zero itself, once, with radius 0", r.k));
            }
            seen.push(r.k);
        } else {
            let k = index.iter().position(|&j| j == r.k).ok_or("no such point")?;
            rest.push(Entry { k, ..r });
        }
    }
    if seen.len() != zero.len() {
        return Err("a support point with value 0 is missing".into());
    }
    let z: Vec<Z> = index.iter().map(|&j| s.z[j]).collect();
    let c = level(&index.iter().map(|&j| times(s.ww[j], s.fw[j])).collect::<Vec<W>>())?;
    roots(&z, &c, &rest, at_infinity, 4.0, s.ez)
}
