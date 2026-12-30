//! Prime ideals prepared once (S2 to S7): valuation and exact division by tau = beta/p, reduction to the residue
//! field and lift.
use sagebrush_fq::{Fq, ResidueField};
use crate::{bits_i64, lg, Elt, FactorError, Field};
use num_traits::Zero;
use sagebrush_bigint::nmod::Modulus;
use sagebrush_bigint::BigInt;
use sagebrush_classgroup::nf::prime::PrimeIdeal;

/// A prime ideal P of the maximal order, above the rational prime p.
#[derive(Clone, Debug)]
pub struct Prime {
    pub p: u64,
    pub e: u32,
    pub f: u32,
    /// its place in [`Field::primes`] and [`Field::primes_above`] of p (the same order each time)
    index: usize,
    /// beta in pP^-1, not in pO, coordinates in (-p/2, p/2]
    beta: Elt,
    /// the matrix of x -> x beta (n rows of n), when its entries fit in an i64, and their most bits
    times_beta: Option<(Vec<i64>, u32)>,
    m: Modulus,
    /// v_P(pi) = 1, integral
    pi: Elt,
    /// the HNF basis of P
    basis: Vec<Vec<BigInt>>,
    res: Option<Residue>,
}

#[derive(Clone, Debug)]
struct Residue {
    field: ResidueField,
    /// the map O -> F_p^f: at j n + i the coordinate at a^j of the image of w_i, in [0, p)
    img: Vec<u64>,
    /// representatives in O of 1, a, ..., a^(f-1)
    lifts: Vec<Elt>,
    /// 1 / residue of u = pi tau
    u_inv: Fq,
}

/// s mod p in [0, p).
fn rem_i128(m: &Modulus, s: i128) -> u64 {
    let a = s.unsigned_abs();
    let r = match u64::try_from(a) {
        Ok(a) => m.reduce(a),
        Err(_) => m.reduce_u128(a),
    };
    if s < 0 { m.neg(r) } else { r }
}

/// Echelon rows over F_p (pivot, row with 1 at the pivot and 0 at the other pivots).
struct Echelon {
    m: Modulus,
    rows: Vec<(usize, Vec<u64>)>,
}

impl Echelon {
    fn reduce(&self, v: &mut [u64]) {
        for (c, r) in &self.rows {
            let t = v[*c];
            if t != 0 {
                for (x, &y) in v.iter_mut().zip(r) {
                    *x = self.m.sub(*x, self.m.mul(t, y));
                }
            }
        }
    }

    /// Adds v (reduced first); whether it was independent.
    fn add(&mut self, mut v: Vec<u64>) -> bool {
        self.reduce(&mut v);
        let Some(c) = v.iter().position(|&x| x != 0) else { return false };
        let inv = self.m.inv(v[c]).unwrap();
        for x in v.iter_mut() {
            *x = self.m.mul(*x, inv);
        }
        for (_, r) in self.rows.iter_mut() {
            let t = r[c];
            if t != 0 {
                for (x, &y) in r.iter_mut().zip(&v) {
                    *x = self.m.sub(*x, self.m.mul(t, y));
                }
            }
        }
        self.rows.push((c, v));
        true
    }
}

/// x A over F_p for a row vector x and a square matrix A (rows).
pub(crate) fn vec_mat(m: &Modulus, x: &[u64], a: &[Vec<u64>]) -> Vec<u64> {
    let mut out = vec![0u64; a[0].len()];
    for (&s, row) in x.iter().zip(a) {
        if s != 0 {
            for (o, &t) in out.iter_mut().zip(row) {
                *o = m.add(*o, m.mul(s, t));
            }
        }
    }
    out
}

/// The inverse of a square matrix over F_p, if it is invertible (Gauss-Jordan).
pub(crate) fn inverse(m: &Modulus, a: &[Vec<u64>]) -> Option<Vec<Vec<u64>>> {
    let k = a.len();
    let mut w: Vec<Vec<u64>> = a.iter().enumerate().map(|(i, r)| {
        let mut r = r.clone();
        r.extend((0..k).map(|j| (i == j) as u64));
        r
    }).collect();
    for c in 0..k {
        let piv = (c..k).find(|&i| w[i][c] != 0)?;
        w.swap(c, piv);
        let inv = m.inv(w[c][c]).unwrap();
        for x in w[c].iter_mut() {
            *x = m.mul(*x, inv);
        }
        for i in 0..k {
            if i != c && w[i][c] != 0 {
                let t = w[i][c];
                let rc = w[c].clone();
                for (x, y) in w[i].iter_mut().zip(&rc) {
                    *x = m.sub(*x, m.mul(t, *y));
                }
            }
        }
    }
    Some(w.into_iter().map(|r| r[k..].to_vec()).collect())
}

impl Prime {
    pub(crate) fn new(k: &Field, q: PrimeIdeal, index: usize) -> Result<Prime, FactorError> {
        let p = q.p;
        let bp = BigInt::from(p);
        let beta = k.reduce_mod(&Elt::from_big(q.beta.clone()), &bp);
        if beta.divisible_by(p) {
            return Err("the valuation element of a prime ideal is in pO".into());
        }
        // (the bilinear table applied once: n^2 products a step in place of n^3)
        let rows: Option<Vec<Vec<i64>>> = (0..k.degree()).map(|i| match k.mul(&k.basis_element(i), &beta) {
            Elt::S(r) => Some(r),
            Elt::B(_) => None,
        }).collect();
        let times_beta = rows.map(|r| {
            let t = r.concat();
            let b = t.iter().map(|&c| bits_i64(c)).max().unwrap_or(0);
            (t, b)
        });
        let mut pr = Prime { p, e: q.e, f: q.f, index, beta, times_beta, m: Modulus::new(p), pi: k.zero(), basis: q.basis.clone(), res: None };
        // S7: pi, or pi + p (then e = 1); reduced modulo p^2, which keeps v_P = 1
        let p2 = &bp * &bp;
        let mut pi = k.reduce_mod(&Elt::from_big(q.pi.clone()), &p2);
        if pr.valuation(k, &pi) != Some(1) {
            pi = k.reduce_mod(&k.add(&pi, &k.mul_int(&k.one(), &bp)), &p2);
        }
        if pr.valuation(k, &pi) != Some(1) {
            return Err(format!("no element of valuation 1 found at a prime above {}", p).into());
        }
        pr.pi = pi;
        pr.res = pr.residue(k)?;
        Ok(pr)
    }

    /// S5, S6: the residue field and the maps, when p^f < 2^64.
    fn residue(&self, k: &Field) -> Result<Option<Residue>, FactorError> {
        let (p, n, f) = (self.p, k.degree(), self.f as usize);
        if p.checked_pow(self.f).is_none() {
            return Ok(None);
        }
        let m = Modulus::new(p);
        let mut w = Echelon { m, rows: vec![] };
        for r in &self.basis {
            w.add(k.order_coords_mod(&Elt::from_big(r.clone()), p));
        }
        if w.rows.len() != n - f {
            return Err(format!("a prime above {} has the wrong index", p).into());
        }
        let pivots: Vec<usize> = w.rows.iter().map(|(c, _)| *c).collect();
        let free: Vec<usize> = (0..n).filter(|c| !pivots.contains(c)).collect();
        let coords = |x: &Elt| -> Vec<u64> {
            let mut v = k.order_coords_mod(x, p);
            w.reduce(&mut v);
            free.iter().map(|&c| v[c]).collect()
        };
        let bp = BigInt::from(p);
        let one = k.one();
        // candidates: the basis elements, then small combinations in a fixed order (own choice)
        let mut seed = 0x9E37_79B9_7F4A_7C15u64 ^ p;
        for attempt in 0..10_000usize {
            sagebrush_interrupt::check();
            let a = if attempt < n {
                k.basis_element(attempt)
            } else {
                Elt::S((0..n).map(|_| {
                    seed ^= seed << 13;
                    seed ^= seed >> 7;
                    seed ^= seed << 17;
                    (seed % p.min(1 << 20)) as i64
                }).collect())
            };
            let mut pows: Vec<Elt> = vec![one.clone()];
            for _ in 0..f {
                let next = k.reduce_mod(&k.mul(pows.last().unwrap(), &a), &bp);
                pows.push(next);
            }
            let mat: Vec<Vec<u64>> = pows[..f].iter().map(&coords).collect();
            let Some(minv) = inverse(&m, &mat) else { continue };
            let last = vec_mat(&m, &coords(&pows[f]), &minv);
            let mut g: Vec<u64> = last.iter().map(|&c| m.neg(c)).collect();
            g.push(1);
            let field = ResidueField::new(p, g).expect("q < 2^64");
            let images: Vec<Vec<u64>> = (0..n).map(|i| vec_mat(&m, &coords(&k.basis_element(i)), &minv)).collect();
            let img = (0..f).flat_map(|j| images.iter().map(move |r| r[j])).collect();
            let lifts = pows[..f].to_vec();
            let mut res = Residue { field, img, lifts, u_inv: 1 };
            let u = self.div_tau(k, &self.pi, 1).expect("v_P(pi) = 1");
            let ur = Self::reduce_with(&res, k, &u);
            res.u_inv = res.field.inv(ur).ok_or("pi tau reduces to 0")?;
            return Ok(Some(res));
        }
        Err(format!("no generator of a residue field above {} was found", p).into())
    }

    fn reduce_with(res: &Residue, k: &Field, x: &Elt) -> Fq {
        let (p, n, f) = (res.field.p(), k.degree(), res.field.f() as usize);
        let m = res.field.modulus();
        match x {
            // |x_i| <= 2^63 and entries below p < 2^32: the sum of n products is exact in an i128 (S5)
            Elt::S(a) if p >> 32 == 0 => (0..f).rev().fold(0u64, |acc, j| {
                let s: i128 = a.iter().zip(&res.img[j * n..(j + 1) * n]).map(|(&c, &t)| c as i128 * t as i128).sum();
                acc * p + rem_i128(m, s)
            }),
            _ => {
                let v = k.order_coords_mod(x, p);
                (0..f).rev().fold(0u64, |acc, j| {
                    acc * p + v.iter().zip(&res.img[j * n..(j + 1) * n]).fold(0, |d, (&c, &t)| m.add(d, m.mul(c, t)))
                })
            }
        }
    }

    /// Its place among the primes above p, as [`Field::primes`] gives them (0 first).
    pub fn index(&self) -> usize {
        self.index
    }

    /// The norm p^f, when it fits in a word.
    pub fn norm_u64(&self) -> Option<u64> {
        self.p.checked_pow(self.f)
    }

    pub fn norm(&self) -> BigInt {
        num_traits::pow(BigInt::from(self.p), self.f as usize)
    }

    /// An integral element of valuation 1 at P.
    pub fn uniformizer(&self) -> &Elt {
        &self.pi
    }

    /// The HNF basis of P over the integral basis.
    pub fn basis(&self) -> &[Vec<BigInt>] {
        &self.basis
    }

    /// The residue field O/P, when q = p^f < 2^64.
    pub fn field(&self) -> Option<&ResidueField> {
        self.res.as_ref().map(|r| &r.field)
    }

    /// x tau, if it is integral (exactly when x is in P, S3 and S4).
    fn step(&self, k: &Field, x: &Elt) -> Option<Elt> {
        if let (Elt::S(a), Some((t, tb))) = (x, &self.times_beta) {
            let n = a.len();
            let b = a.iter().map(|&c| bits_i64(c)).max().unwrap_or(0);
            if self.p <= i64::MAX as u64 && b + tb + lg(n) <= 63 {
                let p = self.p as i64;
                // (each sum is below n 2^(b + tb) <= 2^63)
                let mut out = Vec::with_capacity(n);
                for j in 0..n {
                    let s: i64 = (0..n).map(|i| a[i] * t[i * n + j]).sum();
                    if s % p != 0 {
                        return None;
                    }
                    out.push(s / p);
                }
                return Some(Elt::S(out));
            }
            if b + tb + lg(n) <= 127 {
                let mut out = Vec::with_capacity(n);
                for j in 0..n {
                    let s: i128 = (0..n).map(|i| a[i] as i128 * t[i * n + j] as i128).sum();
                    if rem_i128(&self.m, s) != 0 {
                        return None;
                    }
                    out.push(s / self.p as i128);
                }
                return Some(Elt::from_i128(&out));
            }
        }
        let z = k.mul(x, &self.beta);
        if z.divisible_by(self.p) { Some(z.div_exact(self.p)) } else { None }
    }

    /// v_P(x) for x in O; None for x = 0 (S4).
    pub fn valuation(&self, k: &Field, x: &Elt) -> Option<u32> {
        if x.is_zero() {
            return None;
        }
        if let Some(r) = &self.res {
            if Self::reduce_with(r, k, x) != 0 {
                return Some(0);
            }
        }
        // the content p^a gives e a (own choice: cheaper)
        let mut y = x.clone();
        let mut v = 0u32;
        while y.divisible_by(self.p) {
            y = y.div_exact(self.p);
            v += self.e;
            if v % 64 < self.e {
                sagebrush_interrupt::check();
            }
        }
        let mut steps = 0u32;
        while let Some(z) = self.step(k, &y) {
            y = z;
            v += 1;
            steps += 1;
            if steps.is_multiple_of(64) {
                sagebrush_interrupt::check();
            }
        }
        Some(v)
    }

    /// x tau^k exactly, integral; None if v_P(x) < k. For x = 0, Some(0).
    pub fn div_tau(&self, k: &Field, x: &Elt, kk: u32) -> Option<Elt> {
        let mut y = x.clone();
        for i in 0..kk {
            if y.is_zero() {
                return Some(y);
            }
            y = self.step(k, &y)?;
            if i % 64 == 63 {
                sagebrush_interrupt::check();
            }
        }
        Some(y)
    }

    /// x mod P, for q < 2^64.
    pub fn reduce(&self, k: &Field, x: &Elt) -> Option<Fq> {
        self.res.as_ref().map(|r| Self::reduce_with(r, k, x))
    }

    /// The residue of x tau^k; None if v_P(x) < k or q >= 2^64.
    pub fn reduce_div(&self, k: &Field, x: &Elt, kk: u32) -> Option<Fq> {
        let r = self.res.as_ref()?;
        Some(Self::reduce_with(r, k, &self.div_tau(k, x, kk)?))
    }

    /// The residue of x/d for an integer d != 0: v_P(x) - v_P(d) must be >= 0, else None.
    pub fn reduce_frac(&self, k: &Field, x: &Elt, d: &BigInt) -> Option<Fq> {
        assert!(!d.is_zero(), "division by zero");
        let r = self.res.as_ref()?;
        let ff = &r.field;
        // d = p^a d', d' prime to p: x/d = (x tau^(e a)) / (p tau^e)^a / d'
        let (mut a, mut dd) = (0u32, d.clone());
        let bp = BigInt::from(self.p);
        while (&dd % &bp).is_zero() {
            dd = &dd / &bp;
            a += 1;
        }
        let top = Self::reduce_with(r, k, &self.div_tau(k, x, self.e * a)?);
        let pt = Self::reduce_with(r, k, &self.div_tau(k, &k.mul_int(&k.one(), &bp), self.e).expect("v_P(p) = e"));
        let den = ff.mul(ff.pow(pt, a as u64), sagebrush_bigint::rem_u64(&dd, self.p));
        ff.div(top, den)
    }

    /// An element of O with residue c (S6), coordinates in (-p/2, p/2].
    pub fn lift(&self, k: &Field, c: Fq) -> Option<Elt> {
        let r = self.res.as_ref()?;
        let digits = r.field.unpack(c);
        let mut out = k.zero();
        for (&d, a) in digits.iter().zip(&r.lifts) {
            if d != 0 {
                out = k.add(&out, &k.mul_int(a, &BigInt::from(d)));
            }
        }
        Some(k.reduce_mod(&out, &BigInt::from(self.p)))
    }

    /// An integral y with v_P(y) >= kk and residue of y tau^kk equal to c (S7), reduced modulo p^j with e j > kk.
    pub fn lift_at(&self, k: &Field, c: Fq, kk: u32) -> Option<Elt> {
        let r = self.res.as_ref()?;
        let ff = &r.field;
        let j = kk / self.e + 1;
        let pj = num_traits::pow(BigInt::from(self.p), j as usize);
        // pi^kk modulo p^j, by squarings reduced at each step (a ring map O -> O/p^j O)
        let (mut pw, mut b, mut e) = (k.one(), self.pi.clone(), kk);
        while e > 0 {
            if e & 1 == 1 {
                pw = k.reduce_mod(&k.mul(&pw, &b), &pj);
            }
            e >>= 1;
            if e > 0 {
                b = k.reduce_mod(&k.sqr(&b), &pj);
            }
            sagebrush_interrupt::check();
        }
        let y = k.mul(&self.lift(k, ff.mul(c, ff.pow(r.u_inv, kk as u64)))?, &pw);
        Some(k.reduce_mod(&y, &pj))
    }

    /// Valuations of many elements (None for 0).
    pub fn valuations(&self, k: &Field, xs: &[Elt]) -> Vec<Option<u32>> {
        xs.iter().map(|x| self.valuation(k, x)).collect()
    }

    /// Residues of many elements into out (q < 2^64; else false and out unchanged).
    pub fn reductions(&self, k: &Field, xs: &[Elt], out: &mut [Fq]) -> bool {
        let Some(r) = self.res.as_ref() else { return false };
        for (o, x) in out.iter_mut().zip(xs) {
            *o = Self::reduce_with(r, k, x);
        }
        true
    }
}
