//! Diagonal blocks of order 1 and 2: standard form, small Sylvester equations, and the swap of two neighbours.
use crate::scalar::{exponent, largest, pow2, shift, times, Num, Scalar};
use crate::twofold::Twofold;
use eig_dense::C64;

/// An n x n quasi-triangular matrix T and a matrix U with n columns, to which the same columns' operations are applied.
pub struct Pair<'a, T> {
    pub n: usize,
    pub t: &'a mut [T],
    pub u: &'a mut [T],
}

/// Only this crate can make one, so what asks for one can't be called from outside. (The methods of `Blocks` can be seen
/// through the public trait `Field`; they don't check their arguments. The others ask for a `Pair`.) Only a nightly rustdoc
/// compares the error's code; E0061 is the missing argument.
/// ```compile_fail,E0061
/// fn f<T: schur_reorder::Field>(t: &[T]) {
///     T::eigenvalues(t, 2, 0);
/// }
/// ```
pub struct Inside(pub(crate) ());

/// The order of the diagonal block that starts at j.
pub(crate) fn order<T: Scalar>(t: &[T], n: usize, j: usize) -> usize {
    if j + 1 < n && t[j + 1 + j * n] != T::default() { 2 } else { 1 }
}

impl<T: Scalar> Pair<'_, T> {
    /// T := G^H T G and U := U G for a unitary G (g[c] is column c) on the k rows and columns from j, except for the
    /// diagonal block of order k itself, which the caller replaces.
    fn apply(&mut self, j: usize, k: usize, g: &[[T; 4]; 4]) {
        let n = self.n;
        for col in self.t[(j + k) * n..].chunks_exact_mut(n) {
            let x = &mut col[j..j + k];
            let mut old = [T::default(); 4];
            old[..k].copy_from_slice(x);
            for (x, g) in x.iter_mut().zip(g) {
                *x = (1..k).fold(g[0].conj() * old[0], |s, i| s + g[i].conj() * old[i]);
            }
        }
        for (a, rows) in [(&mut *self.t, j), (&mut *self.u, n)] {
            let mut it = a[j * n..].chunks_exact_mut(n);
            let cols: [&mut [T]; 4] = core::array::from_fn(|c| if c < k { it.next().map_or(&mut [][..], |x| &mut x[..rows]) } else { &mut [][..] });
            for r in 0..rows {
                let old: [T; 4] = core::array::from_fn(|c| if c < k { cols[c][r] } else { T::default() });
                for (c, g) in g.iter().enumerate().take(k) {
                    cols[c][r] = (1..k).fold(old[0] * g[0], |s, i| s + old[i] * g[i]);
                }
            }
        }
    }
}

/// A real 2 x 2 matrix [a b; c d] in standard form with the rotation that takes it there:
/// [a b; c d] = R^T M R, R = [cs -sn; sn cs].
#[derive(Clone, Copy, Debug)]
pub(crate) struct Standard {
    pub a: f64,
    pub b: f64,
    pub c: f64,
    pub d: f64,
    pub cs: f64,
    pub sn: f64,
}

/// The standard form of M = [a b; c d]: upper triangular if its eigenvalues are real, else a = d and b c < 0. M is
/// scaled by a power of two to entries below 2 first, so the result scales with M; the entries returned are to be
/// multiplied by 2^e for the e returned beside them. Adapted from dlanv2.f, LAPACK 3.12.0.
pub(crate) fn standard(m: [f64; 4]) -> (Standard, i32) {
    let e = exponent(largest(&m));
    let [mut a, mut b, mut c, mut d] = m.map(|x| shift(x, -e));
    let (mut cs, mut sn) = (1.0, 0.0);
    let differ = |b: f64, c: f64| (b < 0.0) != (c < 0.0);
    if c == 0.0 {
    } else if b == 0.0 {
        (cs, sn) = (0.0, 1.0);
        (a, d) = (d, a);
        (b, c) = (-c, 0.0);
    } else if a != d || !differ(b, c) {
        // (the difference itself is kept: its half can be 0)
        let gap = a - d;
        let p = 0.5 * gap;
        let most = b.abs().max(c.abs());
        let least = b.abs().min(c.abs()) * if differ(b, c) { -1.0 } else { 1.0 };
        let scale = p.abs().max(most);
        let z = p / scale * p + most / scale * least;
        if z >= 4.0 * f64::EPSILON {
            // real eigenvalues, well apart
            let z = p + (scale.sqrt() * z.sqrt()).copysign(p);
            a = d + z;
            d -= most / z * least;
            let r = c.hypot(z);
            (cs, sn) = (z / r, c / r);
            (b, c) = (b - c, 0.0);
        } else {
            // a complex pair, or real eigenvalues close together: first make the diagonal entries equal
            let sigma = b + c;
            let e = exponent(sigma.abs().max(gap.abs()));
            let (s, t) = (shift(sigma, -e), shift(gap, -e));
            let r = s.hypot(t);
            cs = (0.5 * (1.0 + s.abs() / r)).sqrt();
            sn = -(0.5 * t / (r * cs)) * if s < 0.0 { -1.0 } else { 1.0 };
            let (aa, bb) = (a * cs + b * sn, b * cs - a * sn);
            let (cc, dd) = (c * cs + d * sn, d * cs - c * sn);
            a = aa * cs + cc * sn;
            b = bb * cs + dd * sn;
            c = cc * cs - aa * sn;
            d = dd * cs - bb * sn;
            let mean = 0.5 * (a + d);
            (a, d) = (mean, mean);
            if c != 0.0 && b == 0.0 {
                (b, c) = (-c, 0.0);
                (cs, sn) = (-sn, cs);
            } else if c != 0.0 && !differ(b, c) {
                // real after all
                let (rb, rc) = (b.abs().sqrt(), c.abs().sqrt());
                let p = if c < 0.0 { -rb * rc } else { rb * rc };
                let r = 1.0 / (b + c).abs().sqrt();
                (a, d) = (mean + p, mean - p);
                (b, c) = (b - c, 0.0);
                let (c2, s2) = (rb * r, rc * r);
                (cs, sn) = (cs * c2 - sn * s2, cs * s2 + sn * c2);
            }
        }
    }
    let half = 0.5 * defect([cs, sn], [cs, sn], 1.0);
    (Standard { a, b, c, d, cs: cs + cs * half, sn: sn + sn * half }, e)
}

/// Whether a 2 x 2 block with c != 0 has the standard form already.
pub(crate) fn is_standard(m: [f64; 4]) -> bool {
    let [a, b, c, d] = m;
    a == d && b != 0.0 && c != 0.0 && (b < 0.0) != (c < 0.0)
}

/// Applies the rotation of a standard form to the 2 x 2 block at j, whose entries become those of `s` times 2^e.
fn standardize(w: &mut Pair<f64>, j: usize, (s, e): (Standard, i32)) {
    let (n, p) = (w.n, j + j * w.n);
    let mut g = [[0.0; 4]; 4];
    g[0][..2].copy_from_slice(&[s.cs, s.sn]);
    g[1][..2].copy_from_slice(&[-s.sn, s.cs]);
    if s.sn != 0.0 {
        w.apply(j, 2, &g);
    }
    [w.t[p], w.t[p + n], w.t[p + 1], w.t[p + n + 1]] = [s.a, s.b, s.c, s.d].map(|x| shift(x, e));
}
/// The entries a, b, c, d of the 2 x 2 block at j.
fn block(t: &[f64], n: usize, j: usize) -> [f64; 4] {
    let i = j + j * n;
    [t[i], t[i + n], t[i + 1], t[i + n + 1]]
}

/// What the diagonal blocks of the given T contribute to a row of the result as long as they aren't exchanged.
#[derive(Clone, Copy, Debug)]
pub struct Row<T> {
    /// The entries of the standard form in this row that belong to the block: on, above and below the diagonal. `above` and
    /// `below` are those of the pair, in its first row, and 0 elsewhere.
    pub on: T,
    pub above: T,
    pub below: T,
    /// Whether the row belongs to a pair, and is its first one.
    pub pair: bool,
    pub first: bool,
    /// Whether the block was in standard form already.
    pub kept: bool,
}

/// Solves the m x m system K x = b, m <= 4, by elimination with complete pivoting; a pivot below `smin` > 0 becomes `smin`.
/// Returns an upper bound of 1 / ||K^-1||_1, up to rounding errors of the size of u max |k_ij|: `smin` if a pivot was
/// replaced, else the size of the last pivot, whose reciprocal is an entry of K^-1.
pub(crate) fn solve_small<T: Num>(k: &mut [[T; 4]; 4], b: &mut [T; 4], m: usize, smin: f64) -> f64 {
    let mut place = [0, 1, 2, 3];
    let mut bound = f64::INFINITY;
    for s in 0..m {
        let mut best = (s, s, -1.0);
        for r in s..m {
            for c in s..m {
                if k[r][c].size() > best.2 {
                    best = (r, c, k[r][c].size());
                }
            }
        }
        k.swap(s, best.0);
        b.swap(s, best.0);
        k.iter_mut().for_each(|row| row.swap(s, best.1));
        place.swap(s, best.1);
        if !(best.2 >= smin) {
            k[s][s] = T::of(smin);
            bound = smin;
        }
        for r in s + 1..m {
            let f = k[r][s].over(k[s][s]);
            for c in s + 1..m {
                k[r][c] = k[r][c] - f * k[s][c];
            }
            b[r] = b[r] - f * b[s];
        }
    }
    let mut x = [T::default(); 4];
    for s in (0..m).rev() {
        let v = (s + 1..m).fold(b[s], |v, c| v - k[s][c] * x[place[c]]);
        x[place[s]] = v.over(k[s][s]);
    }
    *b = x;
    bound.min(k[m - 1][m - 1].size())
}

/// Solves A X - X B = C (or A^H X - X B^H = C) for A of order p and B of order q, at most 2; X is stored by columns of
/// length p. Pivots below smin are replaced. Returns what `solve_small` returns.
pub(crate) fn sylvester_small<T: Num>(p: usize, q: usize, adj: bool, a: impl Fn(usize, usize) -> T, b: impl Fn(usize, usize) -> T, c: &mut [T; 4], smin: f64) -> f64 {
    let mut k = [[T::default(); 4]; 4];
    for j in 0..q {
        for i in 0..p {
            let row = &mut k[i + j * p];
            for l in 0..p {
                row[l + j * p] = row[l + j * p] + if adj { a(l, i).conj() } else { a(i, l) };
            }
            for l in 0..q {
                row[i + l * p] = row[i + l * p] - if adj { b(j, l).conj() } else { b(l, j) };
            }
        }
    }
    solve_small(&mut k, c, p * q, smin)
}

/// The reflection I - tau v v^T, v[one] = 1, that takes x (of length 3, not 0) to a multiple of the unit vector `one`.
/// Adapted from dlarfg.f, LAPACK 3.12.0.
fn reflection<N: Num>(x: [N; 3], one: usize) -> ([N; 3], N) {
    // (a power of two doesn't change it, and no square is lost)
    let e = x.iter().filter(|x| x.size() != 0.0).map(|x| exponent(x.size())).max().unwrap_or(0);
    let x = x.map(|x| x.scaled(-e));
    let rest = (0..3).filter(|i| *i != one).fold(N::default(), |s, i| s + x[i] * x[i]);
    let alpha = x[one];
    let r = (alpha * alpha + rest).root();
    let beta = if alpha.round() < 0.0 { r } else { -r };
    let mut v = x.map(|x| x.over(alpha - beta));
    v[one] = N::of(1.0);
    (v, (beta - alpha).over(beta))
}

/// 1 - |x|^2 for a unit vector, or - x . y for two orthogonal ones, by rounded products of twice the precision.
fn defect<const K: usize>(x: [f64; K], y: [f64; K], one: f64) -> f64 {
    // (a product below 2^-300 counts for nothing, and its error would be lost to underflow)
    let far = |a: f64, b: f64| a.abs() < 1e-90 || b.abs() < 1e-90 || (a * b).abs() < 1e-90;
    x.iter().zip(&y).filter(|(a, b)| !far(**a, **b)).fold(Twofold::of(one), |s, (a, b)| s - Twofold::of(*a) * Twofold::of(*b)).hi
}
/// One Newton step for the orthogonality of the m x m matrix G: G + G (I - G^T G) / 2, rounded. The same exchange can come
/// some n^2 / 4 times in one form; without this step its error would come back each time with the same sign.
fn orthogonalize(g: &mut [[f64; 4]; 4], m: usize) {
    let old = *g;
    for c in 0..m {
        let half: [f64; 4] = core::array::from_fn(|i| if i < m { 0.5 * defect(old[i], old[c], (i == c) as u8 as f64) } else { 0.0 });
        for r in 0..m {
            g[c][r] = old[c][r] + (0..m).map(|i| old[i][r] * half[i]).sum::<f64>();
        }
    }
}

/// The orthogonal G, by columns, whose first q columns span the invariant subspace of T22 for D = [T11 T12; 0 T22] with
/// blocks of order p and q, p + q > 2, d[c][r] = D(r, c), entries below 2: Bai and Demmel's direct swap. Adapted from
/// dlaexc.f, LAPACK 3.12.0. A pivot below `small` times the largest entry is replaced. `balance`: the equation for X is
/// solved for balanced blocks (SPEC.md, "The swap", Second attempt).
fn exchange<N: Num>(d: &[[f64; 4]; 4], p: usize, q: usize, balance: bool, small: f64) -> [[f64; 4]; 4] {
    // The equation for S1^-1 T11 S1 2^-a, S2^-1 T22 S2 2^-a and S1^-1 T12 S2 2^-b, where S1 and S2 are diagonal, with 2^e[i]
    // in row i of D; its solution is S1^-1 X S2 2^(a - b).
    let mut e = [0; 4];
    if balance {
        for j in [(0, p), (p, q)].iter().filter(|x| x.1 == 2).map(|x| x.0) {
            // |b| 2^k and |c| 2^-k agree up to a factor of 4
            e[j + 1] = (exponent(d[j][j + 1]) - exponent(d[j + 1][j])) / 2;
        }
    }
    let of = |r: usize, c: usize| shift(d[c][r], e[c] - e[r]);
    // the largest entry: of all, or of the balanced T11 and T22
    let inside = |r: usize, c: usize| (r < p) == (c < p);
    let size = (0..16).map(|i| (i % 4, i / 4)).filter(|(r, c)| !balance || inside(*r, *c)).fold(0.0f64, |m, (r, c)| m.max(of(r, c).abs()));
    let a = exponent(size);
    let top = |c: usize| (0..p).filter(move |r| d[p + c][*r] != 0.0).map(move |r| exponent(d[p + c][r]) + e[p + c] - e[r]);
    let b = (0..q).flat_map(top).max().unwrap_or(0);
    let mut x = [N::default(); 4];
    for c in 0..q {
        for r in 0..p {
            x[r + c * p] = N::of(shift(d[p + c][r], e[p + c] - e[r] - b));
        }
    }
    let k = |at: usize| move |r: usize, c: usize| N::of(shift(d[at + c][at + r], e[at + c] - e[at + r] - a));
    sylvester_small(p, q, false, k(0), k(p), &mut x, small * shift(size, -a));
    // X itself may be beyond the range. Column c of (-X; I) is taken times 2^-f[c], so that no entry is above 2.
    let mut f = [0; 2];
    for c in 0..q {
        let e = |r: usize| e[r] - e[p + c] + b - a;
        f[c] = (0..p).filter(|r| x[r + c * p].size() != 0.0).map(|r| exponent(x[r + c * p].size()) + e(r)).fold(0, i32::max);
    }
    if p == 1 {
        // (here it is the row (1, X) that is scaled)
        f = [f[0].max(f[1]); 2];
    }
    for c in 0..q {
        for r in 0..p {
            x[r + c * p] = x[r + c * p].scaled(e[r] - e[p + c] + b - a - f[c]);
        }
    }
    let one = f.map(|f| N::of(1.0).scaled(-f));
    // The columns of (-X; I) span the subspace. G is a product of reflections: those of the QR decomposition of (-X; I) for
    // p = 2, and for p = 1, q = 2 the one that takes the row (1, X) to a multiple of the last unit vector.
    let mut g = [[N::default(); 4]; 4];
    (0..4).for_each(|i| g[i][i] = N::of(1.0));
    let mut reflect = |(v, tau): ([N; 3], N), at: usize| {
        for r in 0..4 {
            let s = tau * (0..3).fold(N::default(), |s, i| s + g[at + i][r] * v[i]);
            (0..3).for_each(|i| g[at + i][r] = g[at + i][r] - s * v[i]);
        }
    };
    if p == 1 {
        reflect(reflection([one[0], x[0], x[1]], 2), 0);
    } else {
        let h = reflection([-x[0], -x[1], one[0]], 0);
        reflect(h, 0);
        if q == 2 {
            // the second column (-x[2], -x[3], 0, 1) after the first reflection
            let (v, tau) = h;
            let s = tau * (-x[2] - v[1] * x[3]);
            reflect(reflection([-x[3] - s * v[1], -(s * v[2]), one[1]], 0), 1);
        }
    }
    let mut g = g.map(|c| c.map(|x| x.round()));
    orthogonalize(&mut g, p + q);
    g
}

/// How a swap ended that wasn't made: the largest entry left where zeros belong, relative to the blocks' largest entry.
#[derive(Clone, Copy, Debug)]
pub struct Refused(pub f64);

/// The largest relative entry that a swap may set to zero.
const SWAP_LIMIT: f64 = 10.0 * f64::EPSILON;

/// Swaps the neighbouring blocks of order p (at j) and q (at j + p).
pub trait Blocks: Scalar {
    fn swap(w: &mut Pair<Self>, j: usize, p: usize, q: usize) -> Result<(), Refused>;
    /// For w.t = 2^e t0: brings the blocks of w.t into standard form and returns them at the scale of t0. Which blocks are
    /// pairs, and all rotations, are found from t0, whose entries have all their bits.
    fn prepare(w: &mut Pair<Self>, t0: &[Self], e: i32) -> Vec<Row<Self>>;
    /// Brings the blocks from row j to row `end` into standard form.
    fn tidy(w: &mut Pair<Self>, j: usize, end: usize);
    /// The eigenvalues of the block at j (the second one is not used for a block of order 1).
    fn eigenvalues(t: &[Self], n: usize, j: usize, _: Inside) -> [C64; 2];
}

/// Two eigenvalues: the unit vector along (t12, t22 - t11) is an eigenvector for t22. The diagonal entries are exchanged
/// and t12 stays, as it does in exact arithmetic. Adapted from dlaexc.f and ztrexc.f, LAPACK 3.12.0.
fn swap_one<T: Scalar>(w: &mut Pair<T>, j: usize) {
    let (n, i) = (w.n, j + j * w.n);
    let (t11, t12, t22) = (w.t[i], w.t[i + n], w.t[i + n + 1]);
    let d = t22 - t11;
    let e = exponent(t12.size().max(d.size()));
    let (f, g) = if e.abs() > 400 { (shift(t12, -e), shift(d, -e)) } else { (t12, d) };
    let (fs, gs) = (f.size(), g.size());
    let r = fs.hypot(gs);
    // first column (cs, sn), second (-conj sn, cs), cs >= 0
    let (cs, sn) = if gs == 0.0 {
        (1.0, T::default())
    } else if fs == 0.0 {
        // 1 or -1, so that nothing is rounded
        (0.0, T::of(1.0f64.copysign(g.parts().0)))
    } else {
        let sn = if T::COMPLEX {
            // conj(f) / |f|, on a scale of its own since f may be far smaller than r
            let f = shift(f.conj(), -exponent(fs));
            times(g, 1.0 / r) * times(f, 1.0 / f.size())
        } else {
            times(g, 1.0f64.copysign(f.parts().0) / r)
        };
        // one Newton step to length 1 (as in `orthogonalize`)
        let cs = fs / r;
        let (a, b) = sn.parts();
        let half = 0.5 * defect([cs, a, b], [cs, a, b], 1.0);
        (cs + cs * half, sn + times(sn, half))
    };
    let mut m = [[T::default(); 4]; 4];
    m[0][..2].copy_from_slice(&[T::of(cs), sn]);
    m[1][..2].copy_from_slice(&[-sn.conj(), T::of(cs)]);
    w.apply(j, 2, &m);
    (w.t[i], w.t[i + n + 1]) = (t22, t11);
}

impl Blocks for C64 {
    fn swap(w: &mut Pair<C64>, j: usize, _: usize, _: usize) -> Result<(), Refused> {
        swap_one(w, j);
        Ok(())
    }
    fn prepare(w: &mut Pair<C64>, t0: &[C64], _: i32) -> Vec<Row<C64>> {
        let n = w.n;
        (0..n).map(|j| Row { on: t0[j * (n + 1)], above: C64::ZERO, below: C64::ZERO, pair: false, first: true, kept: true }).collect()
    }
    fn tidy(_: &mut Pair<C64>, _: usize, _: usize) {}
    fn eigenvalues(t: &[C64], n: usize, j: usize, _: Inside) -> [C64; 2] {
        [t[j + j * n]; 2]
    }
}

impl Blocks for f64 {
    /// Bai and Demmel's direct swap; adapted from dlaexc.f, LAPACK 3.12.0. An order 1 block keeps its entry exactly.
    /// Nothing is changed if the swap is refused.
    fn swap(w: &mut Pair<f64>, j: usize, p: usize, q: usize) -> Result<(), Refused> {
        if p + q == 2 {
            swap_one(w, j);
            return Ok(());
        }
        let (n, nd) = (w.n, p + q);
        // the blocks, scaled by a power of two to a largest entry in [1, 2): d[c][r] is column c, row r
        let mut d = [[0.0f64; 4]; 4];
        for (c, d) in d.iter_mut().enumerate().take(nd) {
            d[..nd].copy_from_slice(&w.t[j + (j + c) * n..j + (j + c) * n + nd]);
        }
        let e = exponent(d.iter().fold(0.0, |m, d| largest(d).max(m)));
        d.iter_mut().flatten().for_each(|x| *x = shift(*x, -e));
        let size = d.iter().fold(0.0f64, |m, d| largest(d).max(m));
        // the swapped blocks on a copy, G^T D G, and the largest entry where 0 belongs, or change of an order 1 block
        let attempt = |g: &[[f64; 4]; 4]| {
            let mut new = [[0.0; 4]; 4];
            for c in 0..nd {
                let dg: [f64; 4] = core::array::from_fn(|r| (0..nd).map(|i| d[i][r] * g[c][i]).sum());
                for r in 0..nd {
                    new[c][r] = (0..nd).map(|i| g[r][i] * dg[i]).sum();
                }
            }
            let mut left = 0.0f64;
            let mut see = |x: f64| left = if x.is_nan() { f64::INFINITY } else { left.max(x.abs() / size) };
            (0..q).for_each(|c| (q..nd).for_each(|r| see(new[c][r])));
            if p == 1 {
                see(new[nd - 1][nd - 1] - d[0][0]);
            }
            if q == 1 {
                see(new[0][0] - d[nd - 1][nd - 1]);
            }
            (new, left)
        };
        let mut g = exchange::<f64>(&d, p, q, false, f64::EPSILON);
        let (mut new, mut left) = attempt(&g);
        for balance in [true, false] {
            if !(left <= SWAP_LIMIT) {
                // X has a very large and a moderate singular value: its residual counts (SPEC.md, "The swap"). Balanced
                // blocks nearly always do; the others are for coupling that the balance makes too large.
                g = exchange::<Twofold>(&d, p, q, balance, f64::EPSILON * f64::EPSILON);
                (new, left) = attempt(&g);
            }
        }
        if !(left <= SWAP_LIMIT) {
            return Err(Refused(left));
        }
        let (first, last) = (w.t[j + j * n], w.t[j + nd - 1 + (j + nd - 1) * n]);
        w.apply(j, nd, &g);
        for c in 0..nd {
            for r in 0..nd {
                w.t[j + r + (j + c) * n] = if c < q && r >= q { 0.0 } else { shift(new[c][r], e) };
            }
        }
        if p == 1 {
            w.t[j + nd - 1 + (j + nd - 1) * n] = first;
        }
        if q == 1 {
            w.t[j + j * n] = last;
        }
        f64::tidy(w, j, j + nd);
        Ok(())
    }
    fn prepare(w: &mut Pair<f64>, t0: &[f64], e: i32) -> Vec<Row<f64>> {
        let n = w.n;
        let mut rows = Vec::with_capacity(n);
        while rows.len() < n {
            let j = rows.len();
            if order(t0, n, j) == 1 {
                rows.push(Row { on: t0[j * (n + 1)], above: 0.0, below: 0.0, pair: false, first: true, kept: true });
                continue;
            }
            let mut m = block(t0, n, j);
            let kept = is_standard(m);
            let mut pair = true;
            if !kept {
                let (s, scale) = standard(m);
                standardize(w, j, (s, scale + e));
                m = [s.a, s.b, s.c, s.d].map(|x| shift(x, scale));
                pair = s.c != 0.0;
            }
            rows.push(Row { on: m[0], above: m[1], below: m[2], pair, first: true, kept });
            rows.push(Row { on: m[3], above: 0.0, below: 0.0, pair, first: false, kept });
        }
        rows
    }
    fn tidy(w: &mut Pair<f64>, mut j: usize, end: usize) {
        while j < end {
            let k = order(w.t, w.n, j);
            if k == 2 {
                let m = block(w.t, w.n, j);
                if !is_standard(m) {
                    standardize(w, j, standard(m));
                }
            }
            j += k;
        }
    }
    fn eigenvalues(t: &[f64], n: usize, j: usize, _: Inside) -> [C64; 2] {
        if order(t, n, j) == 1 {
            return [C64::new(t[j + j * n], 0.0); 2];
        }
        let mut m = block(t, n, j);
        let mut e = 0;
        if !is_standard(m) {
            // (its entries at their own scale, where none of them is lost)
            let s;
            (s, e) = standard(m);
            if s.c == 0.0 {
                return [C64::new(shift(s.a, e), 0.0), C64::new(shift(s.d, e), 0.0)];
            }
            m = [s.a, s.b, s.c, s.d];
        }
        // sqrt(|b| |c|), of numbers in [1, 2) and [1, 4)
        let (eb, ec) = (exponent(m[1]), exponent(m[2]));
        let odd = (eb + ec) & 1;
        let im = shift((shift(m[1].abs(), odd - eb) * shift(m[2].abs(), -ec)).sqrt(), (eb + ec - odd) / 2 + e);
        let re = shift(m[0], e);
        [C64::new(re, im), C64::new(re, -im)]
    }
}

/// The unit roundoff used in limits, 2^-53.
pub(crate) const UNIT: f64 = f64::EPSILON / 2.0;
/// A power of two far below every number of size 1 that takes part in a solve, and far above the underflow limit.
pub(crate) fn tiny() -> f64 {
    pow2(-400)
}

#[cfg(test)]
mod tests {
    use super::*;
    /// Rows of very different size: with pivots from the first column only, x would be (0, 1). And the bound returned: the
    /// last pivot, or the number that replaces one.
    #[test]
    fn small_solves() {
        let z = [0.0; 4];
        let mut b = [1e20, 2.0, 0.0, 0.0];
        let bound = solve_small(&mut [[1.0, 1e20, 0.0, 0.0], [1.0, 1.0, 0.0, 0.0], z, z], &mut b, 2, 1e-10);
        assert_eq!((b[0], b[1], bound), (1.0, 1.0, 1.0));
        for (last, bound) in [(0.25, 0.25), (1e-11, 1e-10), (0.0, 1e-10)] {
            let mut k = [[3.0, 0.0, 0.0, 0.0], [0.0, last, 0.0, 0.0], [0.0, 0.0, 2.0, 0.0], z];
            assert_eq!(solve_small(&mut k, &mut [1.0; 4], 3, 1e-10), bound);
        }
        // the first pivot is replaced, and the last one is above the limit
        assert_eq!(solve_small(&mut [[0.9, 0.9, 0.0, 0.0], [-0.9, 0.9, 0.0, 0.0], z, z], &mut [1.0; 4], 2, 1.0), 1.0);
    }
    /// The rotation of a standard form has length 1 but for the rounding of its two entries, at most u (cs + |sn|).
    #[test]
    fn rotations_have_length_one() {
        let mut s = 5u64;
        let mut next = || {
            s = s.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
            (s >> 11) as f64 / 4503599627370496.0 - 1.0
        };
        let mut turned = 0;
        for i in 0..20000 {
            let f = [1.0, 1e-3, 1e-9][i % 3];
            let (a, b) = (next(), next());
            let (s, _) = standard([a, b, f * next(), a + f * next()]);
            turned += (s.sn != 0.0) as usize;
            let d = defect([s.cs, s.sn], [s.cs, s.sn], 1.0).abs();
            assert!(d <= 1.001 * UNIT * (s.cs.abs() + s.sn.abs()), "{} {s:?}", d / UNIT);
        }
        assert!(turned > 10000);
    }
}
