//! Are the A_i linearly independent? The Gram matrix alone can't tell: its factorization in doubles is mostly rounding
//! error once two of the A_i are at a distance of about 1e-8. Three steps (SPEC.md, section 4):
//! 1. the Cholesky factorization of G - s I completes: every A_i is far from the span of the others, as a theorem;
//! 2. otherwise the exact rank, modulo the prime 2^61 - 1;
//! 3. and the distances, from combinations of the given A_i evaluated in about 31 digits.

use crate::dense::{axpy, backward, forward, norm, poll, zeros_square, Cancel, Gemm};
use crate::problem::{Block, Item, Scaled};
use crate::schur::gram;
use crate::Error;

/// A_i / ||A_i|| at most this far from the span of the A_i before it is refused.
const NEAR: f64 = 1e-9;
/// Below this squared distance the pivot of the factorization in doubles is not used.
const PIVOT: f64 = 1e-6;

/// Refuses linearly dependent A_i; returns the Cholesky factor (lower triangle) of the Gram matrix of the scaled ones.
/// `mats` are the given C, A_1, ..., as many A_i as `d` has.
pub(crate) fn independence(blocks: &[Block], mats: &[Vec<Item>], d: &Scaled, g: &mut Gemm, cancel: Cancel) -> Result<Vec<f64>, Error> {
    let m = d.a.len();
    let mut l = zeros_square(m)?;
    gram(blocks, &d.a, &mut l, cancel)?;
    // a copy in the upper triangle, which the factorization leaves alone
    for j in 0..m {
        for i in j + 1..m {
            l[j + i * m] = l[i + j * m];
        }
    }
    let diag: Vec<f64> = (0..m).map(|j| l[j * (m + 1)]).collect();
    let again = |l: &mut [f64], s: f64| {
        for j in 0..m {
            l[j * (m + 1)] = diag[j] - s;
            for i in j + 1..m {
                l[i + j * m] = l[j + i * m];
            }
        }
    };
    let s = shift(m, d.a.iter().map(Vec::len).max().unwrap_or(0));
    again(&mut l, s);
    let clear = s < 0.5 && g.chol(&mut l, m, cancel)?.is_none();
    again(&mut l, 0.0);
    if clear && g.chol(&mut l, m, cancel)?.is_none() {
        return Ok(l);
    }
    again(&mut l, 0.0);
    let first = dependent(&mats[1..], cancel)?;
    refined(blocks, &mats[1..], d, first, &mut l, cancel)?;
    Ok(l)
}

/// If the factorization of the computed G - s I completes, the exact G is positive definite with a least eigenvalue above
/// 9e-10: the rest of s is four times the bound for all rounding errors, m (m + nz + 20) u, u = 2^-53.
fn shift(m: usize, nz: usize) -> f64 {
    let m = m as f64;
    1e-9 + 2.0 * f64::EPSILON * m * (m + nz as f64 + 20.0)
}

const P: u64 = (1 << 61) - 1;

fn mul(a: u64, b: u64) -> u64 {
    let x = a as u128 * b as u128;
    add((x as u64) & P, (x >> 61) as u64)
}

fn add(a: u64, b: u64) -> u64 {
    let s = a + b;
    if s >= P { s - P } else { s }
}

/// The double v as a residue: v = +-f 2^e, and 2^61 = 1.
fn residue(v: f64) -> u64 {
    let bits = v.to_bits();
    let power = ((bits >> 52) & 0x7ff) as i64;
    let f = (bits & ((1 << 52) - 1)) | if power > 0 { 1 << 52 } else { 0 };
    let r = mul(f, 1 << (power.max(1) - 1075).rem_euclid(61));
    if v < 0.0 && r != 0 { P - r } else { r }
}

/// A fixed pseudorandom residue for the position k: twenty times "add a constant, cube".
fn mix(k: usize) -> u64 {
    let add_and_cube = |z: u64, v: f64| {
        let z = add(z, residue(v.sqrt()));
        mul(mul(z, z), z)
    };
    (2..22).fold(k as u64 % P, |z, v| add_and_cube(z, v as f64))
}

/// The first row that is a combination of those before it, by elimination in the integers modulo P on the m x m matrix with
/// the elements sum_k a_ik x_k^c, c = 1..m, one x_k per position. If rows 1..k are dependent over the rationals, they are
/// dependent here too, always: so the row found is the first dependent one or an earlier one (earlier when P divides the factor of
/// the dependent row in the relation). The converse: the determinant is the sum over all sets K of m positions of (minor of A in the columns K) times
/// (product of the x_k, k in K) times (Vandermonde determinant of these x_k), by Cauchy and Binet. Every monomial of the term
/// of K contains exactly the x_k with k in K, so the terms of different K can't cancel (with c = 0..m-1 they can, and do when
/// the elements of every row add up to 0). So if some minor is not 0 modulo P, the determinant is a polynomial in the x_k that
/// is not zero, of degree m (m + 1) / 2, and vanishes for a part of at most m (m + 1) / (2 P) of all choices of the x_k.
fn dependent(a: &[Vec<Item>], cancel: Cancel) -> Result<Option<usize>, Error> {
    let m = a.len();
    let at = positions(a)?;
    let point: Vec<u64> = (0..at.len()).map(mix).collect();
    let mut w: Vec<u64> = Vec::new();
    w.try_reserve_exact(m.checked_mul(m).ok_or(Error::OutOfMemory)?).map_err(|_| Error::OutOfMemory)?;
    w.resize(m * m, 0);
    let mut lead = Vec::with_capacity(m);
    for i in 0..m {
        let (done, rest) = w.split_at_mut(i * m);
        let row = &mut rest[..m];
        for (t, x) in a[i].iter().enumerate() {
            if t % 1024 == 0 {
                poll(cancel)?;
            }
            let (x, mut v) = (point[place(&at, x)], residue(x.v));
            for r in row.iter_mut() {
                v = mul(v, x);
                *r = add(*r, v);
            }
        }
        for (j, (before, &q)) in done.chunks_exact(m).zip(&lead).enumerate() {
            if j % 1024 == 0 {
                poll(cancel)?;
            }
            let f = P - row[q];
            row.iter_mut().zip(before).for_each(|(r, b)| *r = add(*r, mul(f, *b)));
        }
        let Some(q) = row.iter().position(|v| *v != 0) else { return Ok(Some(i)) };
        // the inverse by Fermat's theorem
        let (mut inv, mut base, mut e) = (1u64, row[q], P - 2);
        while e > 0 {
            if e & 1 == 1 {
                inv = mul(inv, base);
            }
            base = mul(base, base);
            e >>= 1;
        }
        row.iter_mut().for_each(|r| *r = mul(*r, inv));
        lead.push(q);
    }
    Ok(None)
}

type Place = (usize, usize, usize);

/// the positions with a nonzero in some A_i, sorted
fn positions(a: &[Vec<Item>]) -> Result<Vec<Place>, Error> {
    let mut at: Vec<Place> = Vec::new();
    at.try_reserve_exact(a.iter().map(Vec::len).sum()).map_err(|_| Error::OutOfMemory)?;
    at.extend(a.iter().flatten().map(|x| (x.block, x.col, x.row)));
    at.sort_unstable();
    at.dedup();
    Ok(at)
}

fn place(at: &[Place], x: &Item) -> usize {
    at.partition_point(|p| *p < (x.block, x.col, x.row))
}

/// A number as an unevaluated sum of two doubles (TwoSum and TwoProduct of Ogita, Rump, Oishi 2005).
#[derive(Clone, Copy, Default)]
struct Twofold(f64, f64);

impl Twofold {
    fn of(a: f64, b: f64) -> Twofold {
        let s = a + b;
        let t = s - a;
        Twofold(s, (a - (s - t)) + (b - t))
    }
    fn plus(self, o: Twofold) -> Twofold {
        let (s, t) = (Twofold::of(self.0, o.0), Twofold::of(self.1, o.1));
        let s = Twofold::of(s.0, s.1 + t.0);
        Twofold::of(s.0, s.1 + t.1)
    }
    fn times(self, v: f64) -> Twofold {
        let p = self.0 * v;
        Twofold::of(p, self.0.mul_add(v, -p) + self.1 * v)
    }
    fn by(self, o: Twofold) -> Twofold {
        let p = self.0 * o.0;
        Twofold::of(p, self.0.mul_add(o.0, -p) + (self.0 * o.1 + self.1 * o.0))
    }
}

/// The Cholesky factorization of the Gram matrix column by column, `l` full on entry. An A_k with a small pivot is replaced
/// in the basis by b_k, the rest that is left of it after subtracting its projection on the span of the earlier ones, with
/// norm 1. b_k is kept as a combination of the given A_i, so it is known to about 31 digits less those of 1 / distance,
/// and the basis stays well conditioned. In the end A_k = sum w_i b_i + dist b_k gives row k of the factor of G.
fn refined(blocks: &[Block], a: &[Vec<Item>], d: &Scaled, first: Option<usize>, l: &mut [f64], cancel: Cancel) -> Result<(), Error> {
    let m = a.len();
    let at = positions(a)?;
    // an element off the diagonal counts twice in <A, X>
    let twice: Vec<f64> = at.iter().map(|p| if matches!(blocks[p.0], Block::Dense(_)) && p.1 != p.2 { 2.0 } else { 1.0 }).collect();
    // the given A_i, each times a power of 2 (exact), and their norms
    let unit: Vec<f64> = d.anorm.iter().map(|v| 2f64.powi(-(v.log2().floor() as i32))).collect();
    let size: Vec<f64> = d.anorm.iter().zip(&unit).map(|(v, u)| v * u).collect();
    let rows: Vec<Vec<(usize, f64)>> = a.iter().zip(&unit).map(|(r, u)| r.iter().map(|x| (place(&at, x), x.v * u)).collect()).collect();
    // for the replaced A_k: b_k = sum_i made[k][i] rows[i]
    let mut made: Vec<Option<Vec<Twofold>>> = vec![None; m];
    let mut dist = vec![0.0; m];
    for k in 0..first.unwrap_or(m) {
        poll(cancel)?;
        let (done, rest) = l.split_at_mut(k * m);
        let col = &mut rest[k..m];
        for c in done.chunks_exact(m) {
            if c[k] != 0.0 {
                axpy(-c[k], &c[k..], col);
            }
        }
        if col[0] > PIVOT {
            let p = col[0].sqrt();
            col[0] = p;
            col[1..].iter_mut().for_each(|v| *v /= p);
            continue;
        }
        // rest = sum_i t_i rows[i], t_k = 1; w: the coefficients of A_k in the basis so far
        let mut t = vec![Twofold::default(); k + 1];
        t[k] = Twofold(1.0, 0.0);
        let mut w = vec![0.0; k];
        let mut last = f64::INFINITY;
        let (rest, length) = loop {
            poll(cancel)?;
            let mut r = vec![Twofold::default(); at.len()];
            for (t, row) in t.iter().zip(&rows) {
                row.iter().for_each(|&(p, v)| r[p] = r[p].plus(t.times(v)));
            }
            let length = norm(&r.iter().zip(&twice).map(|(r, q)| r.0 * q.sqrt()).collect::<Vec<_>>());
            // its products with the rows, and with the basis
            let with: Vec<Twofold> = rows[..k].iter().map(|row| row.iter().fold(Twofold::default(), |s, &(p, v)| s.plus(r[p].times(v * twice[p])))).collect();
            let mut c: Vec<f64> = (0..k).map(|i| match &made[i] {
                None => with[i].0 / size[i],
                Some(q) => q.iter().zip(&with).fold(Twofold::default(), |s, (q, h)| s.plus(q.by(*h))).0,
            }).collect();
            let now = norm(&c);
            if !(now < 0.1 * last) || now <= 1e-17 * length {
                break (r, length);
            }
            last = now;
            forward(l, m, k, &mut c);
            backward(l, m, k, &mut c);
            for (i, &v) in c.iter().enumerate() {
                w[i] += v;
                match &made[i] {
                    None => t[i] = t[i].plus(Twofold(-v / size[i], 0.0)),
                    Some(q) => t.iter_mut().zip(q).for_each(|(t, q)| *t = t.plus(q.times(-v))),
                }
            }
        };
        dist[k] = length / size[k];
        if !(dist[k] > NEAR) {
            return Err(Error::Dependent { index: k + 1, distance: dist[k] });
        }
        // row and column k of the factor for the basis; row k of the factor of G waits in the upper triangle
        for j in 0..k {
            l[j + k * m] = (j..k).map(|i| l[i + j * m] * w[i]).sum::<f64>() / size[k];
        }
        for j in 0..k {
            l[k + j * m] = 0.0;
        }
        l[k * (m + 1)] = 1.0;
        for i in k + 1..m {
            l[i + k * m] = rows[i].iter().map(|&(p, v)| v * twice[p] * rest[p].0).sum::<f64>() / (length * size[i]);
        }
        t.iter_mut().for_each(|t| *t = t.times(1.0 / length));
        made[k] = Some(t);
    }
    if let Some(k) = first {
        return Err(Error::Dependent { index: k + 1, distance: 0.0 });
    }
    for k in (0..m).filter(|k| made[*k].is_some()) {
        for j in 0..k {
            l[k + j * m] = l[j + k * m];
        }
        l[k * (m + 1)] = dist[k];
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::problem::{scale, Entry, Problem};

    fn diagonal(a: &[&[f64]]) -> Problem {
        let e: Vec<Entry> = a.iter().enumerate().flat_map(|(k, r)| r.iter().enumerate().map(move |(j, &value)| Entry { mat: k + 1, block: 0, row: j, col: j, value })).collect();
        Problem::new(&[Block::Diag(a[0].len())], &vec![1.0; a.len()], &e).unwrap()
    }

    #[test]
    fn residues() {
        assert_eq!((residue(1.0), residue(-1.0), residue(0.0), residue(5e-324)), (1, P - 1, 0, 1 << (-1074i64).rem_euclid(61)));
        assert_eq!((residue(2f64.powi(61)), residue(2f64.powi(-1)), residue(-6.0)), (1, 1 << 60, P - 6));
        // 0.1 is 3602879701896397 / 2^55
        assert_eq!(mul(residue(0.1), 1 << 55), 3602879701896397);
        assert_eq!((mul(P - 1, P - 1), mul(1 << 60, 4), add(P - 1, 1)), (1, 2, 0));
    }

    #[test]
    fn twofold_arithmetic() {
        // with e = 2^-60: (1 + e) (3 + 2 e) = 3 + 5 e, (1 + 2^-30)^2 = 1 + 2^-29 + e, (1 + e) 3 = 3 + 3 e, sums exact
        let e = 0.5f64.powi(60);
        let pair = |t: Twofold| (t.0, t.1);
        assert_eq!(pair(Twofold(1.0, e).by(Twofold(3.0, 2.0 * e))), (3.0, 5.0 * e));
        let a = 1.0 + 0.5f64.powi(30);
        assert_eq!(pair(Twofold(a, 0.0).by(Twofold(a, 0.0))), (1.0 + 0.5f64.powi(29), e));
        assert_eq!((pair(Twofold(1.0, e).times(3.0)), pair(Twofold(a, 0.0).times(a))), ((3.0, 3.0 * e), (1.0 + 0.5f64.powi(29), e)));
        assert_eq!((pair(Twofold(1.0, e).plus(Twofold(-1.0, e))), pair(Twofold(1.0, e).plus(Twofold(e, e * e)))), ((2.0 * e, 0.0), (1.0, 2.0 * e)));
    }

    #[test]
    fn the_room_for_rounding() {
        // 2^-52 2 (3 (3 + 4 + 20)) = 162 2^-52
        assert_eq!(shift(3, 4), 1e-9 + 162.0 * f64::EPSILON);
    }

    #[test]
    fn exact_rank_of_many_rows() {
        // 60 full rows of 70 integers; then one that is the sum of the first 59, and one that differs from it in an element
        let mut a: Vec<Vec<f64>> = (0..60).map(|i| (0..70).map(|j| ((i * 37 + j * 101 + i * i * j) % 211) as f64 + 1.0).collect()).collect();
        let rank = |a: &[Vec<f64>]| dependent(&diagonal(&a.iter().map(|r| &r[..]).collect::<Vec<_>>()).mats[1..], &|| false).unwrap();
        assert_eq!(rank(&a), None);
        a[59] = (0..70).map(|j| a[..59].iter().map(|r| r[j]).sum()).collect();
        assert_eq!(rank(&a), Some(59));
        a[59][69] += 1.0;
        assert_eq!(rank(&a), None);
    }

    /// both ways to the factor give L L' = G, and the diagonal holds the distances (exact values: check/distance.py --fixed)
    #[test]
    fn factors() {
        let t = 0.5f64.powi(18);
        for (a, want) in [
            (vec![&[-3.0, -3.0, -1.0, 0.0][..], &[-25165823.0, -25165824.0, -8388608.0, 0.0], &[2.0, -1.0, 2.0, 0.0], &[1.0, 1.0, 0.0, 1.0]], [1.0, 1.9840677911924139e-8, 0.73786478737262184, 0.57735026918962576]),
            (vec![&[3.0, 4.0, 0.0, 0.0], &[0.0, 1.0, 0.0, 0.0], &[0.0, 1.0, 1.0, 0.0], &[1.0, 1.0, 1.0, 1.0]], [1.0, 0.6, 0.5f64.sqrt(), 0.5]),
            // A2 = (3, 4 + t), at the distance 3 t / (5 |A2|) = 4.6e-7: too near for a pivot in doubles
            (vec![&[3.0, 4.0, 0.0, 0.0], &[3.0, 4.0 + t, 0.0, 0.0], &[1.0, 1.0, 1.0, 0.0], &[1.0, 1.0, 1.0, 1.0]], [1.0, 0.6 * t / (9.0 + (4.0 + t) * (4.0 + t)).sqrt(), 1.0 / 3f64.sqrt(), 0.5]),
        ] {
            let p = diagonal(&a);
            let d = scale(&p, 4).unwrap();
            let l = independence(&p.blocks, &p.mats, &d, &mut Gemm::new().unwrap(), &|| false).unwrap();
            let at = |i: usize, j: usize| if j <= i { l[i + 4 * j] } else { 0.0 };
            let norm = |r: &[f64]| r.iter().map(|v| v * v).sum::<f64>().sqrt();
            for i in 0..4 {
                assert!((at(i, i) / want[i] - 1.0).abs() < 1e-12, "{i}: {:e} {:e}", at(i, i), want[i]);
                for j in 0..=i {
                    let g = a[i].iter().zip(a[j]).map(|(p, q)| p * q).sum::<f64>() / norm(a[i]) / norm(a[j]);
                    let got: f64 = (0..4).map(|k| at(i, k) * at(j, k)).sum();
                    assert!((got - g).abs() < 1e-15, "{i} {j}: {got} {g}");
                }
            }
        }
    }
}
