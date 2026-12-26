//! An independent check of least-squares polynomial fits: the exact solution of the normal equations over the integers (Bareiss' fraction-free elimination), against which every reported number is measured.
//! No code or formula is shared with the pack: classical polynomials come from integer recurrences for j! P_j and j! L_j, complex problems are solved as real ones of twice the size.
pub mod int;
use int::{split, Int};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Family { Power, Chebyshev, Legendre, Laguerre, Hermite, HermiteE }
/// x, y: (real, imaginary) parts. The degrees fitted, and weights on the residuals (empty: all 1).
pub struct Problem<'a> { pub family: Family, pub x: &'a [(f64, f64)], pub y: &'a [(f64, f64)], pub w: &'a [f64], pub degrees: &'a [usize] }
/// The exact solution: numerators over `det`, each with a power of 2.
pub struct Exact { p: usize, det: Int, coef: Vec<(Int, i64)>, inv: Vec<(Int, i64)>, facts: Vec<Int>, rss: (Int, i64), norms: Vec<f64>, total: f64 }
type Cx = (Int, Int);
fn cmul(a: &Cx, b: &Cx) -> Cx { (a.0.mul(&b.0).sub(&a.1.mul(&b.1)), a.0.mul(&b.1).add(&a.1.mul(&b.0))) }
fn common(v: &[f64]) -> (Vec<Int>, i64) { let s: Vec<_> = v.iter().map(|&a| split(a)).collect(); let e = s.iter().filter(|a| a.0 != 0).map(|a| a.1).min().unwrap_or(0); (s.iter().map(|&(m, k)| if m == 0 { Int::default() } else { Int::of(m).shl((k - e) as usize) }).collect(), e) }

/// None if the solution isn't unique.
pub fn solve(p: &Problem) -> Option<Exact> {
    let (m, n) = (p.x.len(), p.degrees.len()); let flat = |v: &[(f64, f64)]| -> Vec<f64> { v.iter().flat_map(|a| [a.0, a.1]).collect() };
    let (x, ex) = common(&flat(p.x)); let (y, ey) = common(&flat(p.y)); let (w, ew) = if p.w.is_empty() { (vec![Int::of(1); m], 0) } else { common(p.w) };
    // x = X 2^ex. Write x = X' / 2^h with h >= 0, so that 2^(h j) (j!) B_j is an integer.
    let h = (-ex).max(0) as usize; let up = ex.max(0) as usize; let x: Vec<Int> = x.iter().map(|v| v.shl(up)).collect(); let one = Int::of(1).shl(h); let one2 = Int::of(1).shl(2 * h);
    let top = *p.degrees.iter().max()?; let (mut rows, mut rhs): (Vec<Vec<Int>>, Vec<Int>) = (Vec::new(), Vec::new());
    for i in 0..m {
        let z = (x[2 * i].clone(), x[2 * i + 1].clone()); let mut b: Vec<Cx> = vec![(Int::of(1), Int::default())];
        for j in 0..top { let k = j as i64;
            // (a x + s) B_j - t B_{j-1}
            let (a, s, t) = match p.family { Family::Power => (1, 0, 0), Family::Chebyshev => (if j == 0 { 1 } else { 2 }, 0, 1), Family::Legendre => (2 * k + 1, 0, k * k), Family::Laguerre => (-1, 2 * k + 1, k * k), Family::Hermite => (2, 0, 2 * k), Family::HermiteE => (1, 0, k) };
            let l = (z.0.mul(&Int::of(a)).add(&one.mul(&Int::of(s))), z.1.mul(&Int::of(a))); let mut v = cmul(&l, &b[j]);
            if j > 0 { let q = one2.mul(&Int::of(t)); v = (v.0.sub(&q.mul(&b[j - 1].0)), v.1.sub(&q.mul(&b[j - 1].1))); } b.push(v); }
        // c = u + i v: the row (Re B, -Im B) for the real part of y, (Im B, Re B) for the imaginary part
        let (mut r, mut s) = (Vec::new(), Vec::new());
        for &d in p.degrees { r.push(b[d].0.mul(&w[i])); s.push(b[d].1.mul(&w[i])); } for &d in p.degrees { r.push(b[d].1.mul(&w[i]).neg()); s.push(b[d].0.mul(&w[i])); }
        rows.push(r); rows.push(s); rhs.push(y[2 * i].mul(&w[i])); rhs.push(y[2 * i + 1].mul(&w[i]));
    }
    let q = 2 * n; let dot = |f: &dyn Fn(usize) -> (Int, Int)| (0..2 * m).fold(Int::default(), |s, i| { let (a, b) = f(i); s.add(&a.mul(&b)) });
    let mut a: Vec<Vec<Int>> = (0..q).map(|i| { let mut r: Vec<Int> = (0..q).map(|j| dot(&|k| (rows[k][i].clone(), rows[k][j].clone()))).collect(); r.push(dot(&|k| (rows[k][i].clone(), rhs[k].clone()))); r.extend((0..q).map(|j| Int::of((i == j) as i64))); r }).collect();
    let diag: Vec<Int> = (0..q).map(|i| a[i][i].clone()).collect(); let g: Vec<Int> = (0..q).map(|i| a[i][q].clone()).collect(); let yy = dot(&|k| (rhs[k].clone(), rhs[k].clone()));
    let mut det = Int::of(1);
    for k in 0..q { // the Gram matrix is semidefinite: a zero pivot means dependence
        if a[k][k].is_zero() { return None; } let pivot = a[k].clone();
        for i in 0..q { if i != k { let f = a[i][k].clone(); for j in 0..=2 * q { a[i][j] = a[i][j].mul(&pivot[k]).sub(&f.mul(&pivot[j])).div_exact(&det); } } }
        det = pivot[k].clone();
    }
    let mut fact = vec![Int::of(1)]; for j in 1..=top { let f = if matches!(p.family, Family::Legendre | Family::Laguerre) { fact[j - 1].mul(&Int::of(j as i64)) } else { Int::of(1) }; fact.push(f); }
    // coefficient of B_d = (that of the integer column) d! 2^(h d); the inverse Gram matrix likewise
    let deg = |i: usize| p.degrees[i % n]; let hd = |i: usize| (h * deg(i)) as i64;
    let coef: Vec<_> = (0..q).map(|i| (a[i][q].mul(&fact[deg(i)]), ey + hd(i))).collect();
    let inv = (0..q).flat_map(|i| (0..q).map(move |j| (i, j))).map(|(i, j)| (a[i][q + 1 + j].mul(&fact[deg(i)]).mul(&fact[deg(j)]), hd(i) + hd(j) - 2 * ew)).collect();
    let rss = (0..q).fold(yy.mul(&det), |s, i| s.sub(&a[i][q].mul(&g[i])));
    let norms = (0..q).map(|i| (diag[i].ratio(&fact[deg(i)].mul(&fact[deg(i)]), 2 * ew - 2 * hd(i))).sqrt()).collect(); let total = yy.ratio(&Int::of(1), 2 * (ey + ew)).sqrt();
    Some(Exact { p: n, det, coef, inv, facts: fact, rss: (rss, 2 * (ey + ew)), norms, total })
}
/// |v - n / d 2^e|
fn off(v: f64, n: &Int, d: &Int, e: i64) -> f64 { let (m, k) = split(v); if m == 0 { return n.ratio(d, e).abs(); } let lo = k.min(e); Int::of(m).shl((k - lo) as usize).mul(d).sub(&n.shl((e - lo) as usize)).ratio(d, lo).abs() }

impl Exact {
    pub fn coefficient(&self, i: usize) -> (f64, f64) { let f = |i: usize| self.coef[i].0.ratio(&self.det, self.coef[i].1); (f(i), f(i + self.p)) }
    pub fn rss(&self) -> f64 { self.rss.0.ratio(&self.det, self.rss.1) }
    pub fn rss_is_zero(&self) -> bool { self.rss.0.is_zero() }
    /// The largest error of the coefficients (in the order of `degrees`), each times the norm of its column, over the largest coefficient so scaled. Err: not finite, wrong length.
    pub fn coef_error(&self, c: &[(f64, f64)]) -> Result<f64, String> {
        if c.len() != self.p { return Err("length".into()); } if c.iter().any(|v| !v.0.is_finite() || !v.1.is_finite()) { return Err("not finite".into()); }
        let (mut worst, mut size) = (0.0f64, 0.0f64); for i in 0..self.p { for (k, v) in [(i, c[i].0), (i + self.p, c[i].1)] { let (n, e) = &self.coef[k]; worst = worst.max(off(v, n, &self.det, *e) * self.norms[k]); size = size.max(n.ratio(&self.det, *e).abs() * self.norms[k]); } }
        Ok(if worst == 0.0 { 0.0 } else { worst / size })
    }
    /// The relative error of a residual sum of squares; for an exact fit, its size against the data's.
    pub fn rss_error(&self, v: f64) -> f64 { let d = off(v, &self.rss.0, &self.det, self.rss.1); d / if self.rss.0.is_zero() { self.total * self.total } else { self.rss() } }
    /// The largest error of the entries of (A*A)^-1 (p x p by columns, any order given by `at`), against the diagonal.
    pub fn inverse_error(&self, v: &[(f64, f64)], at: impl Fn(usize, usize) -> usize) -> Result<f64, String> {
        let p = self.p; if v.len() != p * p { return Err("length".into()); } let q = 2 * p; let _ = &self.facts; let mut worst = 0.0f64;
        for i in 0..p { for j in 0..p { let e = |k: usize, v: f64| { let (n, s) = &self.inv[k]; off(v, n, &self.det, *s) }; let d = |i: usize| { let (n, s) = &self.inv[i * q + i]; n.ratio(&self.det, *s).sqrt() }; let z = v[at(i, j)];
            // for u + i v the block (v, u) of the real inverse is the imaginary part
            worst = worst.max((e(i * q + j, z.0) + e((i + p) * q + j, z.1)) / d(i) / d(j)); } }
        Ok(worst)
    }
}
/// S.R of a full-rank fit: upper triangular, and v R*R = V*V where V has the powers from n down. Returns the largest error against the norms of the columns.
pub fn check_r(x: &[(f64, f64)], n: usize, r: &[(f64, f64)]) -> Result<f64, String> {
    let p = n + 1; if r.len() != p * p { return Err("length".into()); } for j in 0..p { for i in j + 1..p { if r[j * p + i] != (0.0, 0.0) { return Err("not triangular".into()); } } }
    let (rx, re) = common(&r.iter().flat_map(|v| [v.0, v.1]).collect::<Vec<_>>()); let (xs, xe) = common(&x.iter().flat_map(|v| [v.0, v.1]).collect::<Vec<_>>()); let mut worst = 0.0f64;
    let pw: Vec<Vec<Cx>> = (0..x.len()).map(|i| { let z = (xs[2 * i].clone(), xs[2 * i + 1].clone()); let mut v = vec![(Int::of(1), Int::default())]; for j in 0..n { let t = cmul(&v[j], &z); v.push(t); } v }).collect();
    let conj = |a: &Cx| (a.0.clone(), a.1.neg()); let sum = |a: Cx, b: Cx| (a.0.add(&b.0), a.1.add(&b.1)); let at = |i: usize, j: usize| (rx[2 * (j * p + i)].clone(), rx[2 * (j * p + i) + 1].clone());
    let gram = |a: usize, b: usize| { let s = pw.iter().fold((Int::default(), Int::default()), |s, v| sum(s, cmul(&conj(&v[n - a]), &v[n - b]))); (s, xe * (2 * n - a - b) as i64) };
    for a in 0..p { for b in a..p {
        let u = (0..=a).fold((Int::default(), Int::default()), |s, i| sum(s, cmul(&conj(&at(i, a)), &at(i, b)))); let (g, e) = gram(a, b); let lo = e.min(2 * re); let (se, su) = ((e - lo) as usize, (2 * re - lo) as usize); let one = Int::of(1);
        let d = |f: fn(&Cx) -> &Int| f(&u).shl(su).sub(&f(&g).shl(se)).ratio(&one, lo).abs(); let nm = |k: usize| { let (g, e) = gram(k, k); g.0.ratio(&one, e).sqrt() };
        worst = worst.max((d(|c| &c.0) + d(|c| &c.1)) / nm(a) / nm(b)); } }
    Ok(worst)
}
/// What any minimiser satisfies: at each distinct node the fit equals the mean of the values there, when the nodes are fewer than the coefficients. Exact evaluation of the powers from the highest down; returns the largest error over the largest term.
pub fn check_interpolates(x: &[(f64, f64)], y: &[(f64, f64)], p: &[(f64, f64)]) -> f64 {
    let mut worst = 0.0f64; let n = p.len(); let (ps, pe) = common(&p.iter().flat_map(|v| [v.0, v.1]).collect::<Vec<_>>()); let (xs, xe) = common(&x.iter().flat_map(|v| [v.0, v.1]).collect::<Vec<_>>()); let (ys, ye) = common(&y.iter().flat_map(|v| [v.0, v.1]).collect::<Vec<_>>());
    let h = (-xe).max(0) as usize; let one = Int::of(1);
    for i in 0..x.len() {
        let z = (xs[2 * i].shl(xe.max(0) as usize), xs[2 * i + 1].shl(xe.max(0) as usize)); let mut s: Cx = (Int::default(), Int::default()); let mut big = 0.0f64;
        for j in 0..n { let t = cmul(&s, &z); let c = h * j; s = (t.0.add(&ps[2 * j].shl(c)), t.1.add(&ps[2 * j + 1].shl(c))); let a = (x[i].0.hypot(x[i].1)).powi((n - 1 - j) as i32) * p[j].0.hypot(p[j].1); if a.is_finite() { big = big.max(a); } }
        let same: Vec<usize> = (0..x.len()).filter(|&k| x[k] == x[i]).collect(); let cnt = Int::of(same.len() as i64); let mut m = (Int::default(), Int::default()); for &k in &same { m = (m.0.add(&ys[2 * k]), m.1.add(&ys[2 * k + 1])); big = big.max(y[k].0.abs()).max(y[k].1.abs()); }
        let e = pe - (h * (n - 1)) as i64; let lo = e.min(ye); let d = |a: &Int, b: &Int| a.shl((e - lo) as usize).mul(&cnt).sub(&b.shl((ye - lo) as usize)).ratio(&cnt.mul(&one), lo).abs(); let v = d(&s.0, &m.0) + d(&s.1, &m.1);
        if v > 0.0 { worst = worst.max(v / big); }
    }
    worst
}

#[cfg(test)]
mod tests {
    use super::*;
    fn re(v: &[f64]) -> Vec<(f64, f64)> { v.iter().map(|&a| (a, 0.0)).collect() }
    #[test]
    fn integers() {
        let a = Int::of(-1234567890123456789); let b = Int::of(987654321987654321); let c = a.mul(&b).mul(&a).add(&Int::of(5)); assert_eq!(c.sub(&Int::of(5)).div_exact(&b), a.mul(&a));
        let mut p = Int::of(3); let mut q = Int::of(7); for i in 0..12 { p = p.mul(&p).add(&Int::of(i)); if i < 9 { q = q.mul(&q).sub(&Int::of(i)); } } assert_eq!(p.mul(&q).div_exact(&q), p); assert_eq!(p.shl(100).div_exact(&Int::of(1).shl(100)), p);
        // digits that need the correction step of algorithm D
        let u = Int::of(1).shl(96).sub(&Int::of(1)); let v = Int::of(1).shl(64).sub(&Int::of(1).shl(32)).add(&Int::of(3)); assert_eq!(u.mul(&v).div_exact(&v), u); assert_eq!(u.mul(&v).div_exact(&u), v);
        assert_eq!(Int::of(3).ratio(&Int::of(4), 1), 1.5); assert_eq!(split(-0.75), (-3, -2)); assert_eq!(split(5e-324), (1, -1074));
    }
    /// y = 1, 3, 2, 5 at 0, 1, 2, 3: by hand, slope 11/10, intercept 11/10, rss 27/10; inverse [[7/10, -3/10], [-3/10, 1/5]].
    #[test]
    fn line_by_hand_and_wrong_answers() {
        let (x, y) = (re(&[0.0, 1.0, 2.0, 3.0]), re(&[1.0, 3.0, 2.0, 5.0])); let e = solve(&Problem { family: Family::Power, x: &x, y: &y, w: &[], degrees: &[0, 1] }).unwrap();
        assert!(e.coef_error(&re(&[1.1, 1.1])).unwrap() < 1e-15 && (e.rss() - 2.7).abs() < 1e-15 && e.rss_error(2.7) < 1e-15); let v = re(&[0.7, -0.3, -0.3, 0.2]); assert!(e.inverse_error(&v, |i, j| 2 * i + j).unwrap() < 1e-15);
        // refused
        assert!(e.coef_error(&re(&[1.1, 1.1 + 1e-9])).unwrap() > 1e-10); assert!(e.coef_error(&re(&[f64::NAN, 1.1])).is_err()); assert!(e.coef_error(&re(&[1.1])).is_err()); assert!(e.rss_error(2.7000001) > 1e-9); assert!(e.inverse_error(&re(&[0.7, -0.3, 0.3, 0.2]), |i, j| 2 * i + j).unwrap() > 0.1);
        // squared weights are not weights: with w = 1, 2, 1, 1 the two readings differ
        let w = [1.0, 2.0, 1.0, 1.0]; let e = solve(&Problem { family: Family::Power, x: &x, y: &y, w: &w, degrees: &[0, 1] }).unwrap(); let s = solve(&Problem { family: Family::Power, x: &x, y: &y, w: &[1.0, 2f64.sqrt(), 1.0, 1.0], degrees: &[0, 1] }).unwrap();
        let (a, b) = (s.coefficient(0).0, s.coefficient(1).0); assert!(e.coef_error(&re(&[a, b])).unwrap() > 1e-2);
        let r = [2.0, 0.0, 3.0, 5f64.sqrt()]; assert!(check_r(&re(&[0.0, 1.0, 2.0, 3.0]), 0, &re(&[2.0])).unwrap() == 0.0); assert!(check_r(&x, 1, &re(&r)).unwrap() > 0.1); assert!(check_r(&x, 1, &re(&[14f64.sqrt(), 1.0, 0.0, 1.0])).is_err());
        let s = 14f64.sqrt(); assert!(check_r(&x, 1, &re(&[s, 0.0, 6.0 / s, (4.0 - 36.0 / 14.0f64).sqrt()])).unwrap() < 1e-15);
        assert!(solve(&Problem { family: Family::Power, x: &re(&[1.0, 1.0]), y: &re(&[1.0, 2.0]), w: &[], degrees: &[0, 1] }).is_none());
        assert!(check_interpolates(&re(&[1.0, 1.0, 2.0]), &re(&[1.0, 2.0, 5.0]), &re(&[0.0, 3.5, -2.0])) == 0.0); assert!(check_interpolates(&re(&[1.0, 2.0]), &re(&[1.0, 2.0]), &re(&[0.0, 1.0, 0.5])) > 0.1);
    }
    /// P_2 = (3x^2 - 1)/2, L_2 = 1 - 2x + x^2/2, T_2 = 2x^2 - 1, H_2 = 4x^2 - 2, He_2 = x^2 - 1: x^2 written in each basis.
    #[test]
    fn families() {
        let x = re(&[0.0, 1.0, 2.0, 0.5, -1.0]); let y: Vec<_> = x.iter().map(|v| (v.0 * v.0, 0.0)).collect(); let t = 1.0 / 3.0;
        for (f, c) in [(Family::Power, [0.0, 0.0, 1.0]), (Family::Chebyshev, [0.5, 0.0, 0.5]), (Family::Legendre, [t, 0.0, 2.0 * t]), (Family::Laguerre, [2.0, -4.0, 2.0]), (Family::Hermite, [0.5, 0.0, 0.25]), (Family::HermiteE, [1.0, 0.0, 1.0])] {
            let e = solve(&Problem { family: f, x: &x, y: &y, w: &[], degrees: &[0, 1, 2] }).unwrap(); assert!(e.coef_error(&re(&c)).unwrap() < 1e-16, "{f:?}"); assert!(e.rss_is_zero()); }
        // complex: y = i x at 1, i, 2
        let z = [(1.0, 0.0), (0.0, 1.0), (2.0, 0.0)]; let y = [(0.0, 1.0), (-1.0, 0.0), (0.0, 2.0)]; let e = solve(&Problem { family: Family::Power, x: &z, y: &y, w: &[], degrees: &[0, 1] }).unwrap(); assert_eq!(e.coef_error(&[(0.0, 0.0), (0.0, 1.0)]).unwrap(), 0.0);
        assert!(e.coef_error(&[(0.0, 0.0), (0.0, -1.0)]).unwrap() > 1.0);
    }
}
