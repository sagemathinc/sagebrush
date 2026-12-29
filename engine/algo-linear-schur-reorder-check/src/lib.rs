//! An independent check of reordered Schur forms and of their condition numbers. It shares no code with `schur-reorder`
//! and uses no crate; its numbers are pairs of doubles (`dd.rs`), so its own rounding is far below what it judges.
//! Matrices are plain slices, stored by columns, of f64 or of (f64, f64) for complex numbers. Every refusal is an `Err`
//! with its reason. Nothing that the pack claims about its result is used.
#[allow(dead_code)]
mod dd;
use dd::Dw;

/// An entry of a matrix.
pub trait Entry: Copy + PartialEq {
    const COMPLEX: bool;
    fn pair(self) -> (f64, f64);
}
impl Entry for f64 {
    const COMPLEX: bool = false;
    fn pair(self) -> (f64, f64) {
        (self, 0.0)
    }
}
impl Entry for (f64, f64) {
    const COMPLEX: bool = true;
    fn pair(self) -> (f64, f64) {
        self
    }
}

#[derive(Clone, Copy)]
struct Z(Dw, Dw);
const ZERO: Z = Z(Dw::ZERO, Dw::ZERO);
impl Z {
    fn of(x: (f64, f64)) -> Z {
        Z(Dw::from_f64(x.0), Dw::from_f64(x.1))
    }
    fn plus(self, o: Z) -> Z {
        Z(self.0 + o.0, self.1 + o.1)
    }
    fn minus(self, o: Z) -> Z {
        Z(self.0 - o.0, self.1 - o.1)
    }
    fn times(self, o: Z) -> Z {
        if self.1.hi == 0.0 && o.1.hi == 0.0 {
            return Z(self.0 * o.0, Dw::ZERO);
        }
        Z(self.0 * o.0 - self.1 * o.1, self.0 * o.1 + self.1 * o.0)
    }
    fn conj(self) -> Z {
        Z(self.0, -self.1)
    }
    fn square(self) -> Dw {
        self.0 * self.0 + self.1 * self.1
    }
    fn over(self, o: Z) -> Z {
        let d = o.square();
        let p = self.times(o.conj());
        Z(p.0 / d, p.1 / d)
    }
    fn size(self) -> f64 {
        self.0.hi.hypot(self.1.hi)
    }
}

/// e with 2^e <= |x| < 2^(e+1), found by repeated scaling; 0 for 0 and for numbers that aren't finite, where no scaling
/// would end.
fn power(x: f64) -> i32 {
    if x == 0.0 || !x.is_finite() {
        return 0;
    }
    let (mut x, mut e) = (x.abs(), 0);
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
/// x 2^-e in steps of at most 2^900 (exact unless the result is subnormal).
fn unscale(mut x: f64, mut e: i32) -> f64 {
    while e != 0 {
        let s = e.clamp(-900, 900);
        x *= 2.0f64.powi(-s);
        e -= s;
    }
    x
}
fn most<E: Entry>(a: &[E]) -> Result<f64, String> {
    let mut m = 0.0f64;
    for x in a {
        let (r, i) = x.pair();
        if !r.is_finite() || !i.is_finite() {
            return Err("an entry is not finite".into());
        }
        m = m.max(r.abs()).max(i.abs());
    }
    Ok(m)
}
fn lift<E: Entry>(a: &[E], e: i32) -> Vec<Z> {
    a.iter().map(|x| Z::of((unscale(x.pair().0, e), unscale(x.pair().1, e)))).collect()
}
/// A B, or A B^H.
fn product(a: &[Z], b: &[Z], adjoint: bool, n: usize) -> Vec<Z> {
    let mut c = vec![ZERO; n * n];
    for j in 0..n {
        for k in 0..n {
            let f = if adjoint { b[j + k * n].conj() } else { b[k + j * n] };
            if f.0.hi == 0.0 && f.1.hi == 0.0 {
                continue;
            }
            for i in 0..n {
                c[i + j * n] = c[i + j * n].plus(a[i + k * n].times(f));
            }
        }
    }
    c
}
fn norm(a: impl Iterator<Item = Z>) -> f64 {
    a.fold(Dw::ZERO, |s, x| s + x.square()).sqrt().hi
}
/// ||Q^H Q - I||_F
fn departure(q: &[Z], n: usize) -> f64 {
    let mut s = Dw::ZERO;
    for j in 0..n {
        for i in 0..=j {
            let mut d = (0..n).fold(ZERO, |s, k| s.plus(q[k + i * n].conj().times(q[k + j * n])));
            if i == j {
                d.0 = d.0 - Dw::ONE;
            }
            s = s + d.square() * if i == j { 1.0 } else { 2.0 };
        }
    }
    s.sqrt().hi
}

/// A diagonal block: where it starts, its order, and its eigenvalue (of a pair the one with positive imaginary part).
#[derive(Clone, Copy, Debug)]
struct Block {
    at: usize,
    order: usize,
    re: f64,
    im: f64,
}

/// The blocks of a Schur form scaled by 2^-e; an error if it isn't one, or if a 2 x 2 block has real eigenvalues.
/// `strict`: 2 x 2 blocks must have the standard form a = d, b c < 0.
fn blocks<E: Entry>(t: &[E], n: usize, e: i32, strict: bool) -> Result<Vec<Block>, String> {
    let zero = |i: usize, j: usize| t[i + j * n].pair() == (0.0, 0.0);
    let mut out = Vec::new();
    let mut at = 0;
    while at < n {
        let order = if !E::COMPLEX && at + 1 < n && !zero(at + 1, at) { 2 } else { 1 };
        for j in at..at + order {
            if let Some(i) = (at + order..n).find(|i| !zero(*i, j)) {
                return Err(format!("not a Schur form: entry ({i}, {j})"));
            }
        }
        let g = |i: usize, j: usize| t[at + i + (at + j) * n].pair();
        let (mut re, mut im) = (unscale(g(0, 0).0, e), unscale(g(0, 0).1, e));
        if order == 2 {
            let (a, b, c, d) = (g(0, 0).0, g(0, 1).0, g(1, 0).0, g(1, 1).0);
            if strict && !(a == d && ((b > 0.0 && c < 0.0) || (b < 0.0 && c > 0.0))) {
                return Err(format!("the block at {at} doesn't have the standard form"));
            }
            // the eigenvalues don't change if b is multiplied and c divided by 2^k: equal sizes, so that b c is as
            // large as it can be; then h = (a - d) / 2, b and c on a scale of their own
            let k = if b == 0.0 { 0 } else { (power(c) - power(b)) / 2 };
            let (b, c) = (unscale(b, -k), unscale(c, k));
            let g = power(a.abs().max(d.abs()).max(f64::MIN_POSITIVE)) + 1;
            let h = (Dw::from_f64(unscale(a, g)) - Dw::from_f64(unscale(d, g))) * 0.5;
            let far = if h.hi == 0.0 { i32::MIN } else { power(h.hi) + g };
            let f = far.max(power(c)).max(if b == 0.0 { i32::MIN } else { power(b) });
            let h = if h.hi == 0.0 { h } else { h.mul_pow2((g - f).clamp(-1000, 1000)) };
            let y = -(h * h + Dw::from_f64(unscale(b, f)) * Dw::from_f64(unscale(c, f)));
            if !(y.hi > 0.0) {
                return Err(format!("the block at {at} has real eigenvalues"));
            }
            re = unscale(((Dw::from_f64(unscale(a, g)) + Dw::from_f64(unscale(d, g))) * 0.5).hi, e - g);
            im = unscale(y.sqrt().hi, e - f);
        }
        out.push(Block { at, order, re, im });
        at += order;
    }
    Ok(out)
}

/// How far backward errors of relative size `eps` can move the eigenvalues of a Schur form, by blocks: old eigenvalue i may
/// have become a number z if z lies in a disk of the group of i. The disk of i has radius eps ||T|| kappa, to first order,
/// with kappa = ||x|| ||y|| / |y^H x| for its eigenvectors, or (2 + eps)^(1 - 1/n) eps^(1/n) ||T|| if that is less (no
/// eigenvalue of T + E is farther from all of T's). Both are derived in SPEC.md, "The checker". Disks that touch belong to one
/// group: inside it eigenvalues may have changed places. Numbers below the real axis are reflected.
struct Disks {
    centre: Vec<(f64, f64)>,
    radius: Vec<f64>,
    group: Vec<usize>,
}
impl Disks {
    /// z: the entries of T, scaled; b: its blocks, on the same scale; size: ||T||_F.
    fn new(z: &[Z], n: usize, b: &[Block], size: f64, eps: f64) -> Disks {
        let most = (2.0 + eps).powf(1.0 - 1.0 / n as f64) * eps.powf(1.0 / n as f64) * size;
        let centre: Vec<(f64, f64)> = b.iter().map(|b| (b.re, b.im)).collect();
        let radius: Vec<f64> = (0..b.len()).map(|k| eps * size * sensitivity(z, n, b, k)).map(|r| if r < most { r } else { most }).collect();
        let mut group: Vec<usize> = (0..b.len()).collect();
        for i in 0..b.len() {
            for j in 0..i {
                if distance(centre[i], centre[j]) <= radius[i] + radius[j] && group[i] != group[j] {
                    let (g, h) = (group[i], group[j]);
                    group.iter_mut().filter(|x| **x == g).for_each(|x| *x = h);
                }
            }
        }
        Disks { centre, radius, group }
    }
    fn may_become(&self, i: usize, z: (f64, f64)) -> bool {
        (0..self.group.len()).any(|j| self.group[j] == self.group[i] && distance(self.centre[j], z) <= self.radius[j])
    }
}
fn distance(a: (f64, f64), b: (f64, f64)) -> f64 {
    (a.0 - b.0).hypot(a.1 - b.1)
}

/// ||x|| ||y|| / |y^H x| for the eigenvectors of block k, by substitution in the rows above it and the columns after it.
/// Infinite if a pivot vanishes that is needed.
fn sensitivity(t: &[Z], n: usize, blocks: &[Block], k: usize) -> f64 {
    let b = blocks[k];
    let l = Z(Dw::from_f64(b.re), Dw::from_f64(b.im));
    let at = |i: usize, j: usize| t[i + j * n];
    let (mut x, mut y) = (vec![ZERO; n], vec![ZERO; n]);
    if b.order == 1 {
        x[b.at] = Z(Dw::ONE, Dw::ZERO);
        y[b.at] = x[b.at];
    } else {
        // (T - l) (b, l - a) = 0 and (c, l - a) (T - l) = 0
        let d = l.minus(at(b.at, b.at));
        (x[b.at], x[b.at + 1]) = (at(b.at, b.at + 1), d);
        (y[b.at], y[b.at + 1]) = (at(b.at + 1, b.at), d);
    }
    let inner = (b.at..b.at + b.order).fold(ZERO, |s, i| s.plus(x[i].times(y[i])));
    // a block's equations (T_bb - l) v = r, or v (T_bb - l) = r
    let solve = |b: &Block, r: [Z; 2], left: bool| -> Option<[Z; 2]> {
        if r.iter().all(|r| r.size() == 0.0) {
            return Some([ZERO; 2]);
        }
        let i = b.at;
        let p = at(i, i).minus(l);
        if b.order == 1 {
            return Some([r[0].over(p), ZERO]).filter(|_| p.size() > 0.0);
        }
        let (q, s, u) = if left { (at(i + 1, i), at(i, i + 1), at(i + 1, i + 1).minus(l)) } else { (at(i, i + 1), at(i + 1, i), at(i + 1, i + 1).minus(l)) };
        // [p q; s u] v = r by Cramer's rule
        let det = p.times(u).minus(q.times(s));
        let v = [r[0].times(u).minus(q.times(r[1])).over(det), p.times(r[1]).minus(s.times(r[0])).over(det)];
        Some(v).filter(|_| det.size() > 0.0)
    };
    for o in blocks[..k].iter().rev() {
        let mut r = [ZERO; 2];
        for (i, r) in r.iter_mut().enumerate().take(o.order) {
            *r = (o.at + o.order..b.at + b.order).fold(ZERO, |s, j| s.minus(at(o.at + i, j).times(x[j])));
        }
        let Some(v) = solve(o, r, false) else { return f64::INFINITY };
        x[o.at..o.at + o.order].copy_from_slice(&v[..o.order]);
    }
    for o in &blocks[k + 1..] {
        let mut r = [ZERO; 2];
        for (j, r) in r.iter_mut().enumerate().take(o.order) {
            *r = (b.at..o.at).fold(ZERO, |s, i| s.minus(y[i].times(at(i, o.at + j))));
        }
        let Some(v) = solve(o, r, true) else { return f64::INFINITY };
        y[o.at..o.at + o.order].copy_from_slice(&v[..o.order]);
    }
    let kappa = norm(x.into_iter()) * norm(y.into_iter()) / inner.size();
    if kappa.is_nan() { f64::INFINITY } else { kappa }
}

/// What was found; the limits are the caller's.
#[derive(Clone, Copy, Debug)]
pub struct Report {
    /// ||Q0 T0 Q0^H - Q1 T1 Q1^H||_F / ||T0||_F (or ||A - Q1 T1 Q1^H||_F / ||A||_F).
    pub backward: f64,
    /// ||Q1^H Q1 - I||_F
    pub orthogonality: f64,
    /// The largest distance of an eigenvalue from its place in the old form, relative to ||T0||_F.
    pub moved: f64,
    /// The number of eigenvalues with the largest key.
    pub leading: usize,
    /// Pairs that have become two real eigenvalues.
    pub split: usize,
}

/// Checks that (T1, Q1) is the Schur form (T0, Q0) with its eigenvalues ordered by decreasing `key`, equal keys in the old
/// order, a pair by the larger one of its keys. Q0 = None is the identity. The backward error and the departure from
/// orthogonality must be at most `limit`; order 1 blocks of a form that must keep them are compared exactly. An eigenvalue of
/// a pair must be one that the old one can have become (`Disks`) by a backward error 10 times what was found, plus 10 n u:
/// pairs that rounding can't confuse may not stand in each other's place.
pub fn reordered<E: Entry>(n: usize, t0: &[E], q0: Option<&[E]>, key: &[f64], t1: &[E], q1: &[E], limit: f64) -> Result<Report, String> {
    let l = n.saturating_mul(n);
    if [t0.len(), t1.len(), q1.len(), q0.map_or(l, |q| q.len())] != [l; 4] || key.len() != n {
        return Err("lengths".into());
    }
    if !(limit.is_finite() && limit > 0.0 && limit < 0.1) || key.iter().any(|k| k.is_nan()) {
        return Err("a limit or a key without a meaning".into());
    }
    let m = most(t0)?;
    most(t1)?;
    let e = if m == 0.0 { 0 } else { power(m) };
    let old = blocks(t0, n, e, false)?;
    let new = blocks(t1, n, e, true)?;
    let top = |b: &Block| (b.at..b.at + b.order).map(|i| key[i]).fold(f64::NEG_INFINITY, f64::max);
    let mut want = old.clone();
    want.sort_by(|a, b| top(b).partial_cmp(&top(a)).unwrap_or(std::cmp::Ordering::Equal));
    let highest = want.first().map_or(0.0, top);
    let leading = want.iter().filter(|b| top(b) == highest).map(|b| b.order).sum();
    let z0 = lift(t0, e);
    let size = norm(z0.iter().copied());
    // the eigenvalues in their places; for pairs, where they were and what stands there now
    let (mut moved, mut split, mut k) = (0.0f64, 0, 0);
    let mut pairs: Vec<(usize, (f64, f64))> = Vec::new();
    for w in &want {
        let Some(b) = new.get(k) else { return Err("fewer blocks than before".into()) };
        k += 1;
        if w.order == 1 {
            if b.order != 1 || t1[b.at + b.at * n].pair() != t0[w.at + w.at * n].pair() {
                return Err(format!("position {} doesn't hold the eigenvalue from {}", b.at, w.at));
            }
        } else if b.order == 2 {
            pairs.push((w.at, (b.re, b.im)));
            moved = moved.max((w.re - b.re).hypot(w.im - b.im));
        } else {
            let Some(c) = new.get(k).filter(|c| c.order == 1) else { return Err(format!("half of a pair at {}", b.at)) };
            k += 1;
            split += 1;
            pairs.extend([(w.at, (b.re, 0.0)), (w.at, (c.re, 0.0))]);
            moved = moved.max((w.re - b.re).hypot(w.im)).max((w.re - c.re).hypot(w.im));
        }
    }
    let q1 = {
        if most(q1)? > 2.0 {
            return Err("Q isn't unitary".into());
        }
        lift(q1, 0)
    };
    let before = match q0 {
        None => z0.clone(),
        Some(q) => {
            let q = lift(q, 0);
            product(&product(&q, &z0, false, n), &q, true, n)
        }
    };
    let (backward, orthogonality) = judge(n, &before, size, t1, e, &q1, limit)?;
    if !pairs.is_empty() {
        let disks = Disks::new(&z0, n, &old, size, 10.0 * (backward + orthogonality + n as f64 * f64::EPSILON / 2.0));
        for (at, z) in pairs {
            if !old.iter().position(|b| b.at == at).is_some_and(|i| disks.may_become(i, z)) {
                return Err(format!("the pair from {at} can't have become what stands in its place: wrong order"));
            }
        }
    }
    Ok(Report { backward, orthogonality, moved: if moved == 0.0 { 0.0 } else { moved / size }, leading, split })
}

fn judge<E: Entry>(n: usize, a: &[Z], size: f64, t: &[E], e: i32, q: &[Z], limit: f64) -> Result<(f64, f64), String> {
    let orthogonality = departure(q, n);
    if !(orthogonality <= limit) {
        return Err(format!("Q departs from a unitary matrix by {orthogonality:e}"));
    }
    let after = product(&product(q, &lift(t, e), false, n), q, true, n);
    let r = norm(a.iter().zip(&after).map(|(a, b)| a.minus(*b)));
    let backward = if r == 0.0 { 0.0 } else { r / size };
    if !(backward <= limit) {
        return Err(format!("backward error {backward:e}"));
    }
    Ok((backward, orthogonality))
}

/// Checks a Schur form A = Q T Q^H of a full matrix whose first m eigenvalues, and no others, fulfil `condition`
/// (for a pair: one of the two does). Eigenvalues are taken from the blocks of T.
pub fn sorted<E: Entry>(n: usize, a: &[E], t: &[E], q: &[E], m: usize, condition: &dyn Fn(f64, f64) -> bool, limit: f64) -> Result<Report, String> {
    if [a.len(), t.len(), q.len()] != [n.saturating_mul(n); 3] || !(limit.is_finite() && limit > 0.0 && limit < 0.1) {
        return Err("lengths or limit".into());
    }
    let big = most(a)?;
    most(t)?;
    let e = if big == 0.0 { 0 } else { power(big) };
    let mut leading = 0;
    for b in blocks(t, n, 0, true)? {
        let yes = condition(b.re, b.im) || (b.order == 2 && condition(b.re, -b.im));
        if yes != (b.at < m) {
            return Err(format!("the eigenvalue at {} is on the wrong side", b.at));
        }
        leading += if yes { b.order } else { 0 };
    }
    if leading != m {
        return Err(format!("{leading} leading eigenvalues, not {m}"));
    }
    if most(q)? > 2.0 {
        return Err("Q isn't unitary".into());
    }
    let z = lift(a, e);
    let size = norm(z.iter().copied());
    let (backward, orthogonality) = judge(n, &z, size, t, e, &lift(q, 0), limit)?;
    Ok(Report { backward, orthogonality, moved: 0.0, leading, split: 0 })
}

/// The exact condition numbers of the leading m eigenvalues of T, from the inverse of the matrix of K X = T11 X - X T22 of
/// order m (n - m) <= 100, by elimination.
#[derive(Clone, Copy, Debug)]
pub struct Exact {
    /// 1 / sqrt(1 + ||X||_F^2)
    pub s: f64,
    /// 1 / ||P||_2 >= s, by the largest singular value of X
    pub projector: f64,
    /// 1 / ||K^-1||_1
    pub sep1: f64,
    /// 1 / ||K^-1||_F <= sigma_min(K), a lower bound within sqrt(m (n - m))
    pub sepf: f64,
}
pub fn exact<E: Entry>(n: usize, t: &[E], m: usize) -> Result<Exact, String> {
    let k = n.wrapping_sub(m);
    if t.len() != n.saturating_mul(n) || m == 0 || m >= n || m * k > 100 {
        return Err("size".into());
    }
    let big = most(t)?;
    let e = if big == 0.0 { 0 } else { power(big) };
    let z = lift(t, e);
    let l = m * k;
    // rows of (K | I | vec T12)
    let width = 2 * l + 1;
    let mut a = vec![ZERO; l * width];
    for j in 0..k {
        for i in 0..m {
            let row = &mut a[(i + j * m) * width..][..width];
            for p in 0..m {
                row[p + j * m] = row[p + j * m].plus(z[i + p * n]);
            }
            for p in 0..k {
                row[i + p * m] = row[i + p * m].minus(z[m + p + (m + j) * n]);
            }
            row[l + i + j * m] = Z(Dw::ONE, Dw::ZERO);
            row[2 * l] = z[i + (m + j) * n];
        }
    }
    for s in 0..l {
        let p = (s..l).max_by(|x, y| a[x * width + s].size().total_cmp(&a[y * width + s].size())).unwrap_or(s);
        if !(a[p * width + s].size() > 1e-28) {
            return Err("the two parts have a common eigenvalue".into());
        }
        (0..width).for_each(|c| a.swap(p * width + c, s * width + c));
        let pivot: Vec<Z> = a[s * width..(s + 1) * width].iter().map(|x| x.over(a[s * width + s])).collect();
        for r in 0..l {
            let f = a[r * width + s];
            for c in s..width {
                a[r * width + c] = if r == s { pivot[c] } else { a[r * width + c].minus(f.times(pivot[c])) };
            }
        }
    }
    let x: Vec<Z> = (0..l).map(|r| a[r * width + 2 * l]).collect();
    let xf = norm(x.iter().copied());
    let col = |c: usize| (0..l).map(|r| a[r * width + l + c].size()).sum::<f64>();
    let sep1 = 1.0 / (0..l).map(col).fold(0.0, f64::max);
    let sepf = 1.0 / norm((0..l * l).map(|i| a[(i / l) * width + l + i % l]));
    // ||X||_2 by the power method on X^H X, from every unit vector
    let mut two = 0.0f64;
    for start in 0..k {
        let mut v = vec![ZERO; k];
        v[start] = Z(Dw::ONE, Dw::ZERO);
        for _ in 0..200 {
            let u: Vec<Z> = (0..m).map(|i| (0..k).fold(ZERO, |s, j| s.plus(x[i + j * m].times(v[j])))).collect();
            two = two.max(norm(u.iter().copied()) / norm(v.iter().copied()));
            let w: Vec<Z> = (0..k).map(|j| (0..m).fold(ZERO, |s, i| s.plus(x[i + j * m].conj().times(u[i])))).collect();
            let f = norm(w.iter().copied());
            if f == 0.0 {
                break;
            }
            v = w.iter().map(|w| Z(w.0 / f, w.1 / f)).collect();
        }
    }
    Ok(Exact { s: 1.0 / xf.hypot(1.0), projector: 1.0 / two.hypot(1.0), sep1: unscale(sep1, -e), sepf: unscale(sepf, -e) })
}
