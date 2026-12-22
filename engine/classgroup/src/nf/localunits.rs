//! Local power classes: for a prime ideal P of a maximal order O above p
//! and a prime m, the coordinates of x in L_P^* / L_P^{*m} (L = O tensor Q)
//! as a vector over F_m, for every x in L^*.  These are the local conditions
//! of descents (m = 2: 2- and 4-descent; m = 3: 3-descent) and of S-unit
//! Selmer groups.
//!
//! The theory is standard (Cohen, "Advanced Topics in Computational Number
//! Theory", ch. 4; Neukirch, "Algebraic Number Theory", II.3 and II.5):
//!
//! - x = u pi^v with u a P-unit; the first coordinate is v mod m.
//! - tame (p != m): u mod m-th powers is its m-th power residue class in
//!   F_q^* / F_q^{*m} (q = p^f), one more coordinate when m | q - 1.
//! - wild (p = m): u^(q-1) lies in U_1 = 1 + P, and U_k = 1 + P^k lies in
//!   U_1^p for k > e p / (p - 1).  U_1 / U_k has the polycyclic
//!   presentation by g_{i,j} = 1 + z_{i,j} (levels i = 1..k-1, z_{i,j} in
//!   P^i with residues a basis of P^i / P^{i+1}) with relations
//!   g_{i,j}^p = (its discrete log, in higher levels).  Modulo p-th powers
//!   that is F_p^N / span(the logs of g_{i,j}^p mod p), of dimension
//!   e f + [mu_p in L_P]: that dimension is checked on every call.
//!
//! Residues need no ideal powers: with beta in p P^-1 \ p O (kept by the
//! prime decomposition for valuations), x beta^i / p^i lies in O for every
//! x in P^i (at P' != P above p, beta lies in P'^{e'}), and its class
//! mod P is the level-i coefficient of x.  Arithmetic is mod p^K O, which
//! lies in P^{K e}; K is chosen above every level used.

use super::order::Order;
use super::prime::PrimeIdeal;
use sagebrush_bigint::{BigInt, BigRational};
use num_integer::Integer;
use num_traits::{One, Zero};

/// Row echelon form of vectors over F_p (p prime, small): the pivot of each
/// row, rows reduced so that each pivot column is zero in the other rows.
#[derive(Clone, Debug, Default)]
pub struct Echelon {
    pub p: u64,
    pub n: usize,
    pub rows: Vec<Vec<u64>>,
    pub pivots: Vec<usize>,
}

fn inv_mod(a: u64, p: u64) -> u64 {
    // p prime, a != 0 mod p
    let (mut t, mut nt, mut r, mut nr) = (0i128, 1i128, p as i128, (a % p) as i128);
    while nr != 0 {
        let q = r / nr;
        (t, nt) = (nt, t - q * nt);
        (r, nr) = (nr, r - q * nr);
    }
    t.rem_euclid(p as i128) as u64
}

impl Echelon {
    pub fn new(p: u64, n: usize) -> Echelon {
        Echelon { p, n, rows: vec![], pivots: vec![] }
    }

    /// v reduced by the rows (its pivot columns made zero).
    pub fn reduce(&self, v: &[u64]) -> Vec<u64> {
        let p = self.p;
        let mut v: Vec<u64> = v.iter().map(|x| x % p).collect();
        for (r, &c) in self.rows.iter().zip(&self.pivots) {
            let a = v[c];
            if a != 0 {
                for (x, y) in v.iter_mut().zip(r) {
                    *x = (*x + (p - a) * y) % p;
                }
            }
        }
        v
    }

    /// Adds v; true if it was independent of the rows.
    pub fn add(&mut self, v: &[u64]) -> bool {
        let p = self.p;
        let mut v = self.reduce(v);
        let Some(c) = v.iter().position(|&x| x != 0) else { return false };
        let s = inv_mod(v[c], p);
        for x in v.iter_mut() {
            *x = *x * s % p;
        }
        for (r, &_c) in self.rows.iter_mut().zip(&self.pivots) {
            let a = r[c];
            if a != 0 {
                for (x, y) in r.iter_mut().zip(&v) {
                    *x = (*x + (p - a) * y) % p;
                }
            }
        }
        self.rows.push(v);
        self.pivots.push(c);
        true
    }

    pub fn rank(&self) -> usize {
        self.rows.len()
    }

    /// The coordinates of v in F_p^n / span(rows): v reduced, at the
    /// non-pivot columns (n - rank of them).
    pub fn quotient(&self, v: &[u64]) -> Vec<u64> {
        let r = self.reduce(v);
        (0..self.n).filter(|c| !self.pivots.contains(c)).map(|c| r[c]).collect()
    }
}

fn to_fp(x: &[BigInt], p: u64) -> Vec<u64> {
    let bp = BigInt::from(p);
    x.iter().map(|c| u64::try_from(c.mod_floor(&bp)).unwrap()).collect()
}

/// The structure of L_P^* / L_P^{*m} for one prime ideal, with the
/// coordinate map.
pub struct LocalPowerClasses<'a> {
    o: &'a Order,
    pr: &'a PrimeIdeal,
    pub m: u64,
    /// P mod p, as a subspace of O / p O (rank n - f)
    p_echelon: Echelon,
    /// modulus p^K for all arithmetic
    modulus: BigInt,
    /// q = p^f
    q: BigInt,
    kind: Kind,
}

enum Kind {
    /// p != m and m does not divide q - 1: the valuation only
    TameTrivial,
    /// p != m, m | q - 1: zeta a primitive m-th root of unity mod P
    Tame { zeta_powers: Vec<Vec<BigInt>> },
    /// p == m
    Wild(Box<Wild>),
}

struct Wild {
    /// the first level not used: U_k lies in U_1^p
    k: u32,
    /// for each level i = 1..k-1: the f elements z_{i,j}, and the inverse
    /// (over F_p) of the matrix of their level-i residues
    gens: Vec<Vec<Vec<BigInt>>>,
    gen_inv: Vec<Vec<Vec<BigInt>>>,
    solve: Vec<(Echelon, Vec<Vec<u64>>)>,
    /// F_p^N / span(relations), N = (k-1) f
    relations: Echelon,
}

impl<'a> LocalPowerClasses<'a> {
    /// The structure for P (m prime).  Errors only on an internal
    /// inconsistency (the presentation's dimension), never on valid input.
    pub fn new(o: &'a Order, pr: &'a PrimeIdeal, m: u64) -> Result<LocalPowerClasses<'a>, String> {
        let p = pr.p;
        let bp = BigInt::from(p);
        let mut p_echelon = Echelon::new(p, o.n);
        for row in &pr.basis {
            p_echelon.add(&to_fp(row, p));
        }
        // the residue field has p^f elements: the quotient has dimension f
        if o.n - p_echelon.rank() != pr.f as usize {
            return Err(format!("local classes: P mod p has rank {} (n = {}, f = {})", p_echelon.rank(), o.n, pr.f));
        }
        let q = bp.pow(pr.f);
        let wild = p == m;
        let k = if wild { pr.e * (p as u32) / (p as u32 - 1) + 1 } else { 1 };
        // levels used: up to k (dlog) and k + (relations): K e > 2 k
        let big_k = 2 * k + 4;
        let modulus = bp.pow(big_k);
        let mut s = LocalPowerClasses { o, pr, m, p_echelon, modulus, q: q.clone(), kind: Kind::TameTrivial };
        if !wild {
            let qm1 = &q - BigInt::one();
            if (&qm1 % BigInt::from(m)).is_zero() {
                let e = &qm1 / BigInt::from(m);
                // zeta = t^((q-1)/m) != 1 mod P for some t among small elements
                let mut zeta = None;
                'search: for t in s.small_elements() {
                    if s.residue(&t).iter().all(|&c| c == 0) {
                        continue;
                    }
                    let z = o.pow_mod(&t, &e, &bp);
                    let one = o.one();
                    let d: Vec<BigInt> = z.iter().zip(&one).map(|(a, b)| a - b).collect();
                    if s.residue(&d).iter().any(|&c| c != 0) {
                        zeta = Some(z);
                        break 'search;
                    }
                }
                let zeta = zeta.ok_or("local classes: no m-th root of unity found mod P")?;
                let mut zp = vec![o.one()];
                for _ in 1..m {
                    let next = o.mul_mod(zp.last().unwrap(), &zeta, &bp);
                    zp.push(next);
                }
                s.kind = Kind::Tame { zeta_powers: zp };
            }
        } else {
            s.kind = Kind::Wild(Box::new(s.wild_structure(k)?));
        }
        Ok(s)
    }

    /// Small elements of O: the basis, then sums and differences of pairs,
    /// then 1 + basis elements times small integers.
    fn small_elements(&self) -> Vec<Vec<BigInt>> {
        let n = self.o.n;
        let e = |i: usize| -> Vec<BigInt> { (0..n).map(|j| BigInt::from((i == j) as i32)).collect() };
        let mut out = vec![];
        for i in 0..n {
            out.push(e(i));
        }
        for i in 0..n {
            for j in 0..n {
                if i != j {
                    out.push(e(i).iter().zip(e(j)).map(|(a, b)| a + b).collect());
                    out.push(e(i).iter().zip(e(j)).map(|(a, b)| a - b).collect());
                }
            }
        }
        for c in 2..20i32 {
            for i in 0..n {
                let mut v = e(i);
                v[0] += BigInt::from(c);
                out.push(v);
                let mut w: Vec<BigInt> = e(i).into_iter().map(|x| x * BigInt::from(c)).collect();
                w[0] += BigInt::one();
                out.push(w);
            }
        }
        // and pseudo-random elements (a fixed sequence): at a large prime
        // every small element can be an m-th power mod P, so the searches
        // for a non-m-th power and for a primitive root need these
        let mut st: u64 = 0x9E37_79B9_7F4A_7C15;
        for _ in 0..2000 {
            let v: Vec<BigInt> = (0..n).map(|_| {
                st = st.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
                BigInt::from(((st >> 33) % 2_000_001) as i64 - 1_000_000)
            }).collect();
            out.push(v);
        }
        out
    }

    /// The class of x (in O) mod P, as coordinates in O / P = F_p^f.
    pub fn residue(&self, x: &[BigInt]) -> Vec<u64> {
        self.p_echelon.quotient(&to_fp(x, self.pr.p))
    }

    /// v_P(x), at most cap (x is known mod p^K; cap below K e).
    fn valuation_capped(&self, x: &[BigInt], cap: u32) -> u32 {
        let bp = BigInt::from(self.pr.p);
        let mut y: Vec<BigInt> = x.iter().map(|c| c.mod_floor(&self.modulus)).collect();
        let mut v = 0;
        while v < cap {
            let z = self.o.mul(&y, &self.pr.beta);
            if z.iter().all(|c| (c % &bp).is_zero()) {
                y = z.into_iter().map(|c| c / &bp).collect();
                v += 1;
            } else {
                break;
            }
        }
        v
    }

    /// x beta^i / p^i (x in P^i): in O, its class mod P the level-i
    /// coefficient of x.
    fn shift(&self, x: &[BigInt], i: u32) -> Vec<BigInt> {
        let bp = BigInt::from(self.pr.p);
        let mut y: Vec<BigInt> = x.to_vec();
        for _ in 0..i {
            y = self.o.mul(&y, &self.pr.beta);
            debug_assert!(y.iter().all(|c| (c % &bp).is_zero()));
            y = y.into_iter().map(|c| c.div_floor(&bp)).collect();
        }
        y
    }

    /// A P-unit u in O with x = u (beta/p)^-v, and v = v_P(x) (x in O,
    /// nonzero, v below the cap).
    fn unit_part(&self, x: &[BigInt]) -> Result<(u32, Vec<BigInt>), String> {
        // exact: x is nonzero and exact here
        let v = super::prime::valuation(self.o, self.pr, x);
        let u = self.shift(x, v);
        Ok((v, u.into_iter().map(|c| c.mod_floor(&self.modulus)).collect()))
    }

    fn sub_one(&self, x: &[BigInt]) -> Vec<BigInt> {
        let one = self.o.one();
        x.iter().zip(&one).map(|(a, b)| (a - b).mod_floor(&self.modulus)).collect()
    }

    fn wild_structure(&self, k: u32) -> Result<Wild, String> {
        let p = self.pr.p;
        let f = self.pr.f as usize;
        let o = self.o;
        // pi1 with v_P(pi1) = 1
        let mut pi1 = None;
        for cand in std::iter::once(self.pr.pi.clone()).chain(self.small_elements()).chain(std::iter::once({
            let mut v = vec![BigInt::zero(); o.n];
            v[0] = BigInt::from(p);
            v
        })) {
            if self.valuation_capped(&cand, 2) == 1 {
                pi1 = Some(cand);
                break;
            }
            let c2: Vec<BigInt> = cand.iter().zip(&self.pr.pi).map(|(a, b)| a + b).collect();
            if self.valuation_capped(&c2, 2) == 1 {
                pi1 = Some(c2);
                break;
            }
        }
        let pi1 = pi1.ok_or("local classes: no uniformizer found")?;
        let mut gens = vec![];
        let mut gen_inv = vec![];
        let mut solve = vec![];
        let mut pow = o.one();
        let exp_inv = (&self.q).pow(k - 1) - BigInt::one(); // inverse in U_1 / U_k
        for i in 1..k {
            pow = o.mul_mod(&pow, &pi1, &self.modulus);
            // z = pi1^i w_t for basis elements w_t, keeping those whose
            // level-i residues are independent
            let mut ech = Echelon::new(p, f);
            let mut zs = vec![];
            let mut res = vec![];
            for t in self.small_elements() {
                let z = o.mul_mod(&pow, &t, &self.modulus);
                if self.valuation_capped(&z, i) < i {
                    continue;
                }
                let r = self.residue(&self.shift(&z, i));
                if ech.add(&r) {
                    zs.push(z);
                    res.push(r);
                    if zs.len() == f {
                        break;
                    }
                }
            }
            if zs.len() != f {
                return Err(format!("local classes: level {} spans {} of {}", i, zs.len(), f));
            }
            // coefficients of a residue r in the basis res: solve by
            // echelon on the augmented rows [res_j | e_j]
            let mut aug = Echelon::new(p, 2 * f);
            for (j, r) in res.iter().enumerate() {
                let mut row = r.clone();
                row.extend((0..f).map(|l| (l == j) as u64));
                aug.add(&row);
            }
            let mut inv_rows = vec![vec![0u64; f]; f];
            for (row, &c) in aug.rows.iter().zip(&aug.pivots) {
                if c < f {
                    inv_rows[c] = row[f..].to_vec();
                }
            }
            let one = o.one();
            let g: Vec<Vec<BigInt>> = zs.iter().map(|z| z.iter().zip(&one).map(|(a, b)| (a + b).mod_floor(&self.modulus)).collect()).collect();
            let gi: Vec<Vec<BigInt>> = g.iter().map(|x| o.pow_mod(x, &exp_inv, &self.modulus)).collect();
            gens.push(g);
            gen_inv.push(gi);
            solve.push((Echelon::new(p, f), inv_rows));
        }
        let mut w = Wild { k, gens, gen_inv, solve, relations: Echelon::new(p, (k as usize - 1) * f) };
        // relations: the logs of g^p, mod p
        let bp = BigInt::from(p);
        let mut rel = Echelon::new(p, (k as usize - 1) * f);
        for i in 0..w.gens.len() {
            for j in 0..f {
                let gp = o.pow_mod(&w.gens[i][j], &bp, &self.modulus);
                let l = self.dlog_u1(&w, &gp)?;
                rel.add(&l.iter().map(|x| x % p).collect::<Vec<_>>());
            }
        }
        w.relations = rel;
        let dim = w.relations.n - w.relations.rank();
        let ef = (self.pr.e * self.pr.f) as usize;
        if dim != ef && dim != ef + 1 {
            return Err(format!("local classes: U_1 / U_1^p has dimension {}, not e f = {} or e f + 1", dim, ef));
        }
        Ok(w)
    }

    /// The discrete log of w in U_1 / U_k over the generators (exponents
    /// in [0, p) at each step, summed).
    fn dlog_u1(&self, wild: &Wild, w: &[BigInt]) -> Result<Vec<u64>, String> {
        let p = self.pr.p;
        let f = self.pr.f as usize;
        let k = wild.k;
        let mut e = vec![0u64; (k as usize - 1) * f];
        let mut w: Vec<BigInt> = w.iter().map(|c| c.mod_floor(&self.modulus)).collect();
        let mut i = 1;
        loop {
            let d = self.sub_one(&w);
            let v = self.valuation_capped(&d, k);
            if v < i {
                return Err("local classes: not in U_1".into());
            }
            if v >= k {
                return Ok(e);
            }
            i = v;
            let r = self.residue(&self.shift(&d, i));
            let (_, inv_rows) = &wild.solve[i as usize - 1];
            // coefficients s with r = sum s_j res_j: s = r * inv
            let mut s = vec![0u64; f];
            for (c, &rc) in r.iter().enumerate() {
                if rc != 0 {
                    for j in 0..f {
                        s[j] = (s[j] + rc * inv_rows[c][j]) % p;
                    }
                }
            }
            for j in 0..f {
                if s[j] != 0 {
                    e[(i as usize - 1) * f + j] += s[j];
                    let gi = &wild.gen_inv[i as usize - 1][j];
                    let gs = self.o.pow_mod(gi, &BigInt::from(s[j]), &self.modulus);
                    w = self.o.mul_mod(&w, &gs, &self.modulus);
                }
            }
            let d2 = self.sub_one(&w);
            if self.valuation_capped(&d2, k) <= i {
                return Err(format!("local classes: dlog made no progress at level {}", i));
            }
        }
    }

    /// The dimension of L_P^* / L_P^{*m} over F_m.
    pub fn dim(&self) -> usize {
        1 + match &self.kind {
            Kind::TameTrivial => 0,
            Kind::Tame { .. } => 1,
            Kind::Wild(w) => w.relations.n - w.relations.rank(),
        }
    }

    /// The coordinates of x (in O, nonzero).
    pub fn coords_integral(&self, x: &[BigInt]) -> Result<Vec<u64>, String> {
        let m = self.m;
        let p = self.pr.p;
        let bp = BigInt::from(p);
        let (v, u) = self.unit_part(x)?;
        let mut out = vec![(v as u64) % m];
        match &self.kind {
            Kind::TameTrivial => {}
            Kind::Tame { zeta_powers } => {
                let e = (&self.q - BigInt::one()) / BigInt::from(m);
                let w = self.o.pow_mod(&u, &e, &bp);
                let mut found = None;
                for (j, z) in zeta_powers.iter().enumerate() {
                    let d: Vec<BigInt> = w.iter().zip(z).map(|(a, b)| a - b).collect();
                    if self.residue(&d).iter().all(|&c| c == 0) {
                        found = Some(j as u64);
                        break;
                    }
                }
                out.push(found.ok_or("local classes: residue symbol is not an m-th root of unity")?);
            }
            Kind::Wild(w) => {
                let qm1 = &self.q - BigInt::one();
                let u1 = self.o.pow_mod(&u, &qm1, &self.modulus);
                let l = self.dlog_u1(w, &u1)?;
                out.extend(w.relations.quotient(&l));
            }
        }
        Ok(out)
    }

    /// v_P(x) for a nonzero element given in order coordinates (exact).
    pub fn valuation_of(&self, x: &[BigRational]) -> Result<i64, String> {
        let den = x.iter().fold(BigInt::one(), |a, c| a.lcm(c.denom()));
        let num: Vec<BigInt> = x.iter().map(|c| (c * BigRational::from_integer(den.clone())).to_integer()).collect();
        if num.iter().all(|c| c.is_zero()) {
            return Err("local classes: zero element".into());
        }
        let vn = super::prime::valuation(self.o, self.pr, &num) as i64;
        // v_P(den) = e v_p(den) for den in Z
        let bp = BigInt::from(self.pr.p);
        let mut d = den;
        let mut vd = 0i64;
        while (&d % &bp).is_zero() {
            d /= &bp;
            vd += 1;
        }
        Ok(vn - vd * self.pr.e as i64)
    }

    /// The coordinates of a rational element given in order coordinates.
    pub fn coords(&self, x: &[BigRational]) -> Result<Vec<u64>, String> {
        let den = x.iter().fold(BigInt::one(), |a, c| a.lcm(c.denom()));
        let num: Vec<BigInt> = x.iter().map(|c| (c * BigRational::from_integer(den.clone())).to_integer()).collect();
        if num.iter().all(|c| c.is_zero()) {
            return Err("local classes: zero element".into());
        }
        let a = self.coords_integral(&num)?;
        let mut d = vec![BigInt::zero(); self.o.n];
        let one = self.o.one();
        for (x, y) in d.iter_mut().zip(&one) {
            *x = y * &den;
        }
        let b = self.coords_integral(&d)?;
        let m = self.m;
        // den > 0 (an lcm of denominators)
        Ok(a.iter().zip(&b).map(|(x, y)| (x + m - y) % m).collect())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::nf::order::maximal_order;

    fn poly(c: &[i64]) -> Vec<BigInt> {
        c.iter().map(|&x| BigInt::from(x)).collect()
    }

    /// A deterministic stream of small nonzero elements of O.
    fn elements(n: usize, count: usize, seed: u64) -> Vec<Vec<BigInt>> {
        let mut s = seed;
        let mut out = vec![];
        while out.len() < count {
            let v: Vec<BigInt> = (0..n).map(|_| {
                s = s.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
                BigInt::from(((s >> 33) % 41) as i64 - 20)
            }).collect();
            if v.iter().any(|c| !c.is_zero()) {
                out.push(v);
            }
        }
        out
    }

    /// For every prime above p: the dimension, and checks that the map is
    /// a homomorphism onto F_m^dim that kills m-th powers.
    fn check(f: &[i64], p: u64, m: u64) -> Vec<usize> {
        let f = poly(f);
        let (o, _) = maximal_order(&f).unwrap();
        let dk = o.disc().unwrap();
        let primes = crate::nf::prime::decompose(&o, &dk, p).unwrap();
        let mut dims = vec![];
        for pr in &primes {
            let lc = LocalPowerClasses::new(&o, pr, m).unwrap();
            let d = lc.dim();
            let xs = elements(o.n, 60, 7 + p * 31 + m);
            let mut span = Echelon::new(m, d);
            for (i, x) in xs.iter().enumerate() {
                let cx = lc.coords_integral(x).unwrap();
                assert_eq!(cx.len(), d);
                span.add(&cx);
                // m-th powers map to zero
                let mut xm = o.one();
                for _ in 0..m {
                    xm = o.mul(&xm, x);
                }
                assert!(lc.coords_integral(&xm).unwrap().iter().all(|&c| c == 0), "x^m not trivial");
                // homomorphism
                let y = &xs[(i + 1) % xs.len()];
                let cy = lc.coords_integral(y).unwrap();
                let cxy = lc.coords_integral(&o.mul(x, y)).unwrap();
                let sum: Vec<u64> = cx.iter().zip(&cy).map(|(a, b)| (a + b) % m).collect();
                assert_eq!(cxy, sum, "not a homomorphism at {:?} {:?}", x, y);
            }
            // onto F_m^d (random elements of O hit every class)
            assert_eq!(span.rank(), d, "classes of random elements span {} of {}", span.rank(), d);
            dims.push(d);
        }
        dims
    }

    #[test]
    fn wild_squares() {
        // Q(i) at 2: e = 2, f = 1, -1 in L: 1 + 2 + 1
        assert_eq!(check(&[1, 0, 1], 2, 2), vec![4]);
        // Q(sqrt 2) at 2
        assert_eq!(check(&[-2, 0, 1], 2, 2), vec![4]);
        // Q(sqrt 5) at 2: inert, f = 2
        assert_eq!(check(&[-1, -1, 1], 2, 2), vec![4]);
        // Q(sqrt -7) at 2: split, two copies of Q_2 (1 + 1 + 1 each)
        assert_eq!(check(&[2, -1, 1], 2, 2), vec![3, 3]);
        // x^4 - 2 at 2: totally ramified, 1 + 4 + 1
        assert_eq!(check(&[-2, 0, 0, 0, 1], 2, 2), vec![6]);
    }

    #[test]
    fn wild_cubes() {
        // Q(cbrt 2) at 3: e = 3, no cube roots of unity: 1 + 3
        assert_eq!(check(&[-2, 0, 0, 1], 3, 3), vec![4]);
        // Q(zeta_3) at 3: e = 2, mu_3 inside: 1 + 2 + 1
        assert_eq!(check(&[1, 1, 1], 3, 3), vec![4]);
        // Q(i) at 3: inert, f = 2, no mu_3: 1 + 2
        assert_eq!(check(&[1, 0, 1], 3, 3), vec![3]);
    }

    /// At a large ramified prime every small integer may be a square mod P:
    /// the non-square search must still succeed (Q(sqrt 107762) at 53881,
    /// where 23 is a non-square unit).
    #[test]
    fn large_prime_residue_symbol() {
        let f = poly(&[-107762, 0, 1]);
        let (o, _) = maximal_order(&f).unwrap();
        let dk = o.disc().unwrap();
        let primes = crate::nf::prime::decompose(&o, &dk, 53881).unwrap();
        assert_eq!(primes.len(), 1);
        let lc = LocalPowerClasses::new(&o, &primes[0], 2).unwrap();
        assert_eq!(lc.dim(), 2);
        let one = lc.coords_integral(&poly(&[1, 0])).unwrap();
        let c23 = lc.coords_integral(&poly(&[23, 0])).unwrap();
        assert_ne!(one, c23);
    }

    #[test]
    fn tame() {
        // Q(i) at 5, squares: two primes, F_5^* / squares has order 2
        assert_eq!(check(&[1, 0, 1], 5, 2), vec![2, 2]);
        // Q(i) at 3, cubes: q = 9, 3 does not divide 8
        assert_eq!(check(&[1, 0, 1], 3, 2), vec![2]);
        // Q(i) at 7, cubes: inert, q = 49 and 3 | 48
        assert_eq!(check(&[1, 0, 1], 7, 3), vec![2]);
        // Q(i) at 5, cubes: split, q = 5 and 3 does not divide 4
        assert_eq!(check(&[1, 0, 1], 5, 3), vec![1, 1]);
        // Q(i) at 13, cubes: 3 | 12
        assert_eq!(check(&[1, 0, 1], 13, 3), vec![2, 2]);
    }
}
