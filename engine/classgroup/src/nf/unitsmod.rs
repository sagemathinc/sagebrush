//! The unit group (O/P^k)^* of a maximal order modulo a prime-ideal power,
//! with a discrete logarithm: its invariants d_1 | d_2 | ... (cyclic
//! factors), and for every P-unit x of O its coordinates in
//! Z/d_1 x Z/d_2 x ...  This is the local piece of ray class groups, of
//! S-unit Selmer groups and of descent; `localunits` computes the
//! quotient modulo m-th powers directly, and the tests check that the two
//! agree.
//!
//! The theory is standard (Cohen, "Advanced Topics in Computational Number
//! Theory", 4.2; Neukirch, "Algebraic Number Theory", II.3):
//! (O/P^k)^* = F_q^* x U_1/U_k (orders q - 1 and q^(k-1), coprime).
//!
//! - F_q^*: a primitive root (checked against the prime factors of q - 1)
//!   and Pohlig-Hellman with baby-step giant-step in each prime-order
//!   subgroup.  A prime factor of q - 1 above 2^44 makes the logarithm
//!   refuse (the structure is still known), never guess.
//! - U_1/U_k: the polycyclic presentation by g_{i,j} = 1 + z_{i,j}
//!   (levels i = 1..k-1; the residues of z_{i,j} a basis of P^i/P^{i+1})
//!   with relations p e_{i,j} = log(g_{i,j}^p); its Smith form gives the
//!   invariants, and the transform maps logs to coordinates.
//!
//! The Teichmueller split: x = w t with t = x^(q^(k-1)) in the image of
//! F_q^* (order dividing q - 1) and w = x / t in U_1.

use super::order::Order;
use super::prime::PrimeIdeal;
use super::localunits::Echelon;
use sagebrush_bigint::BigInt;
use num_integer::Integer;
use num_traits::{One, Signed, Zero, ToPrimitive};

/// The largest prime factor of q - 1 for which the logarithm runs
/// baby-step giant-step (2^22 steps each way at most).
const BSGS_MAX: u64 = 1 << 44;

pub struct UnitsModPk<'a> {
    o: &'a Order,
    pr: &'a PrimeIdeal,
    pub k: u32,
    p_echelon: Echelon,
    modulus: BigInt,
    q: BigInt,
    /// the prime factorisation of q - 1
    qm1: Vec<(BigInt, u32)>,
    /// a primitive root of F_q, lifted to O
    gamma: Vec<BigInt>,
    /// U_1/U_k: generators by level, their inverses, and the residue solver
    gens: Vec<Vec<Vec<BigInt>>>,
    gen_inv: Vec<Vec<Vec<BigInt>>>,
    solve: Vec<Vec<Vec<u64>>>,
    /// the Smith form of the relations: invariants (> 1) and the transform
    /// columns kept for them
    wild_inv: Vec<BigInt>,
    wild_v: Vec<Vec<BigInt>>,
    wild_keep: Vec<usize>,
}

fn to_fp(x: &[BigInt], p: u64) -> Vec<u64> {
    let bp = BigInt::from(p);
    x.iter().map(|c| c.mod_floor(&bp).to_u64().unwrap()).collect()
}

impl<'a> UnitsModPk<'a> {
    pub fn new(o: &'a Order, pr: &'a PrimeIdeal, k: u32) -> Result<UnitsModPk<'a>, String> {
        if k == 0 {
            return Err("units mod P^k: k must be at least 1".into());
        }
        let p = pr.p;
        let bp = BigInt::from(p);
        let mut p_echelon = Echelon::new(p, o.n);
        for row in &pr.basis {
            p_echelon.add(&to_fp(row, p));
        }
        if o.n - p_echelon.rank() != pr.f as usize {
            return Err("units mod P^k: P mod p has the wrong rank".into());
        }
        let q = bp.pow(pr.f);
        let qm1v = &q - BigInt::one();
        let qm1 = if qm1v.is_one() { vec![] } else { super::factor::factor(&qm1v)? };
        // K: p^K O lies in P^(K e); levels up to k and the relations' k
        let big_k = k + 4;
        let modulus = bp.pow(big_k);
        let mut s = UnitsModPk { o, pr, k, p_echelon, modulus, q, qm1, gamma: vec![], gens: vec![], gen_inv: vec![],
                                 solve: vec![], wild_inv: vec![], wild_v: vec![], wild_keep: vec![] };
        s.gamma = s.primitive_root()?;
        s.wild_structure()?;
        Ok(s)
    }

    fn small_elements(&self) -> Vec<Vec<BigInt>> {
        let n = self.o.n;
        let e = |i: usize| -> Vec<BigInt> { (0..n).map(|j| BigInt::from((i == j) as i32)).collect() };
        let mut out = vec![];
        for i in 0..n {
            out.push(e(i));
        }
        for c in 1..40i32 {
            for i in 0..n {
                let mut v = e(i);
                v[0] += BigInt::from(c);
                out.push(v);
                for j in 0..n {
                    if j != i {
                        let mut w = e(i);
                        w[j] += BigInt::from(c);
                        out.push(w);
                    }
                }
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

    fn residue(&self, x: &[BigInt]) -> Vec<u64> {
        self.p_echelon.quotient(&to_fp(x, self.pr.p))
    }

    fn is_one_mod_p(&self, x: &[BigInt]) -> bool {
        let one = self.o.one();
        let d: Vec<BigInt> = x.iter().zip(&one).map(|(a, b)| a - b).collect();
        self.residue(&d).iter().all(|&c| c == 0)
    }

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

    fn shift(&self, x: &[BigInt], i: u32) -> Vec<BigInt> {
        let bp = BigInt::from(self.pr.p);
        let mut y = x.to_vec();
        for _ in 0..i {
            y = self.o.mul(&y, &self.pr.beta);
            y = y.into_iter().map(|c| c.div_floor(&bp)).collect();
        }
        y
    }

    fn sub_one(&self, x: &[BigInt]) -> Vec<BigInt> {
        let one = self.o.one();
        x.iter().zip(&one).map(|(a, b)| (a - b).mod_floor(&self.modulus)).collect()
    }

    fn primitive_root(&self) -> Result<Vec<BigInt>, String> {
        let bp = BigInt::from(self.pr.p);
        let qm1 = &self.q - BigInt::one();
        for t in self.small_elements() {
            if self.residue(&t).iter().all(|&c| c == 0) {
                continue;
            }
            if self.qm1.iter().all(|(l, _)| !self.is_one_mod_p(&self.o.pow_mod(&t, &(&qm1 / l), &bp))) {
                return Ok(t);
            }
        }
        Err("units mod P^k: no primitive root among the small elements".into())
    }

    /// log_gamma(x) in Z/(q-1) for x a unit mod P (Pohlig-Hellman).
    fn tame_log(&self, x: &[BigInt]) -> Result<BigInt, String> {
        let bp = BigInt::from(self.pr.p);
        let qm1 = &self.q - BigInt::one();
        let mut acc = BigInt::zero();
        let mut modacc = BigInt::one();
        for (l, a) in &self.qm1 {
            let la = l.pow(*a);
            let cof = &qm1 / &la;
            let g1 = self.o.pow_mod(&self.gamma, &cof, &bp);       // order l^a
            let h1 = self.o.pow_mod(x, &cof, &bp);
            let gl = self.o.pow_mod(&g1, &l.pow(a - 1), &bp);        // order l
            let lu = l.to_u64().filter(|&v| v <= BSGS_MAX).ok_or_else(|| format!("units mod P^k: q - 1 has the prime factor {} (above the logarithm's bound)", l))?;
            // digits of the log of h1 base g1 in base l
            let mut e = BigInt::zero();
            let g1inv = self.o.pow_mod(&g1, &(&la - BigInt::one()), &bp);
            for j in 0..*a {
                // (h1 g1^-e)^(l^(a-1-j)) = gl^(digit)
                let t = self.o.mul_mod(&h1, &self.o.pow_mod(&g1inv, &e, &bp), &bp);
                let t = self.o.pow_mod(&t, &l.pow(a - 1 - j), &bp);
                let d = self.bsgs(&gl, &t, lu)?;
                e += BigInt::from(d) * l.pow(j);
            }
            // CRT: acc mod modacc, e mod la
            let (_, u, _) = extended_gcd(&modacc, &la);
            let diff = (&e - &acc).mod_floor(&la);
            acc = &acc + &modacc * ((diff * u).mod_floor(&la));
            modacc = &modacc * &la;
            acc = acc.mod_floor(&modacc);
        }
        Ok(acc.mod_floor(&qm1.max(BigInt::one())))
    }

    /// The d in [0, l) with g^d = t mod P (g of order l).
    fn bsgs(&self, g: &[BigInt], t: &[BigInt], l: u64) -> Result<u64, String> {
        let bp = BigInt::from(self.pr.p);
        let m = ((l as f64).sqrt() as u64) + 1;
        let mut table = std::collections::HashMap::new();
        let mut cur = self.o.one();
        for j in 0..m {
            table.entry(self.residue(&cur)).or_insert(j);
            cur = self.o.mul_mod(&cur, g, &bp);
        }
        // giant step g^-m
        let ginvm = self.o.pow_mod(g, &(BigInt::from(l) - BigInt::from(m % l)).mod_floor(&BigInt::from(l)), &bp);
        let mut y = t.iter().map(|c| c.mod_floor(&bp)).collect::<Vec<_>>();
        for i in 0..=m {
            if let Some(&j) = table.get(&self.residue(&y)) {
                let d = (i * m + j) % l;
                return Ok(d);
            }
            y = self.o.mul_mod(&y, &ginvm, &bp);
        }
        Err("units mod P^k: no discrete logarithm found (not in the subgroup)".into())
    }

    fn wild_structure(&mut self) -> Result<(), String> {
        let k = self.k;
        if k == 1 {
            return Ok(());
        }
        let p = self.pr.p;
        let f = self.pr.f as usize;
        let o = self.o;
        let mut pi1 = None;
        let mut cands = vec![self.pr.pi.clone()];
        let mut pv = vec![BigInt::zero(); o.n];
        pv[0] = BigInt::from(p);
        cands.push(pv);
        cands.extend(self.small_elements());
        for c in cands {
            if self.valuation_capped(&c, 2) == 1 {
                pi1 = Some(c);
                break;
            }
            let c2: Vec<BigInt> = c.iter().zip(&self.pr.pi).map(|(a, b)| a + b).collect();
            if self.valuation_capped(&c2, 2) == 1 {
                pi1 = Some(c2);
                break;
            }
        }
        let pi1 = pi1.ok_or("units mod P^k: no uniformizer found")?;
        let ord_u1 = (&self.q).pow(k - 1);
        let exp_inv = &ord_u1 - BigInt::one();
        let mut pow = o.one();
        let one = o.one();
        for i in 1..k {
            pow = o.mul_mod(&pow, &pi1, &self.modulus);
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
                return Err(format!("units mod P^k: level {} spans {} of {}", i, zs.len(), f));
            }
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
            let g: Vec<Vec<BigInt>> = zs.iter().map(|z| z.iter().zip(&one).map(|(a, b)| (a + b).mod_floor(&self.modulus)).collect()).collect();
            let gi: Vec<Vec<BigInt>> = g.iter().map(|x| o.pow_mod(x, &exp_inv, &self.modulus)).collect();
            self.gens.push(g);
            self.gen_inv.push(gi);
            self.solve.push(inv_rows);
        }
        // relations p e_{i,j} - log(g_{i,j}^p)
        let n = (k as usize - 1) * f;
        let bp = BigInt::from(p);
        let mut rel = vec![];
        for i in 0..self.gens.len() {
            for j in 0..f {
                let gp = o.pow_mod(&self.gens[i][j], &bp, &self.modulus);
                let l = self.log_u1(&gp)?;
                let mut row: Vec<BigInt> = l.into_iter().map(|x| -x).collect();
                row[i * f + j] += &bp;
                rel.push(row);
            }
        }
        let a = sagebrush_arith::zmat::ZMat::from_rows(rel);
        let sf = sagebrush_arith::smith::smith_form(&a)?;
        // group order check: the product of the invariants is q^(k-1)
        let mut prod = BigInt::one();
        for t in 0..n {
            let d = sf.d.get(t, t).clone();
            if d.is_zero() {
                return Err("units mod P^k: the relations are singular".into());
            }
            prod *= &d;
            if !d.is_one() {
                self.wild_inv.push(d.clone().abs());
                self.wild_keep.push(t);
            }
        }
        if prod.abs() != ord_u1 {
            return Err(format!("units mod P^k: the presentation has order {}, not q^(k-1) = {}", prod, ord_u1));
        }
        self.wild_v = (0..n).map(|r| (0..n).map(|c| sf.v.get(r, c).clone()).collect()).collect();
        Ok(())
    }

    /// The exponents (over the generators g_{i,j}) of w in U_1/U_k.
    fn log_u1(&self, w: &[BigInt]) -> Result<Vec<BigInt>, String> {
        let p = self.pr.p;
        let f = self.pr.f as usize;
        let k = self.k;
        let mut e = vec![BigInt::zero(); (k as usize - 1) * f];
        let mut w: Vec<BigInt> = w.iter().map(|c| c.mod_floor(&self.modulus)).collect();
        let mut i = 1;
        loop {
            let d = self.sub_one(&w);
            let v = self.valuation_capped(&d, k);
            if v < i {
                return Err("units mod P^k: not in U_1".into());
            }
            if v >= k {
                return Ok(e);
            }
            i = v;
            let r = self.residue(&self.shift(&d, i));
            let inv_rows = &self.solve[i as usize - 1];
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
                    e[(i as usize - 1) * f + j] += BigInt::from(s[j]);
                    let gs = self.o.pow_mod(&self.gen_inv[i as usize - 1][j], &BigInt::from(s[j]), &self.modulus);
                    w = self.o.mul_mod(&w, &gs, &self.modulus);
                }
            }
            if self.valuation_capped(&self.sub_one(&w), k) <= i {
                return Err(format!("units mod P^k: the logarithm made no progress at level {}", i));
            }
        }
    }

    /// The invariants: q - 1 for F_q^* (when q > 2), then those of U_1/U_k.
    /// (The group is their direct product; the factors are not merged
    /// into a divisor chain.)
    pub fn invariants(&self) -> Vec<BigInt> {
        let mut out = vec![];
        let qm1 = &self.q - BigInt::one();
        if !qm1.is_one() {
            out.push(qm1);
        }
        out.extend(self.wild_inv.iter().cloned());
        out
    }

    /// The coordinates of a P-unit x of O (order coordinates), one per
    /// invariant, each reduced modulo it.
    pub fn log(&self, x: &[BigInt]) -> Result<Vec<BigInt>, String> {
        if self.residue(x).iter().all(|&c| c == 0) {
            return Err("units mod P^k: not a unit mod P".into());
        }
        let mut out = vec![];
        let qm1 = &self.q - BigInt::one();
        if !qm1.is_one() {
            out.push(self.tame_log(x)?);
        }
        if self.k > 1 {
            // w = x / teich(x), teich(x) = x^(q^(k-1)); x^(q^(k-1)) has the
            // same tame log, and lies in the image of F_q^*, so w is in U_1
            let ord_u1 = (&self.q).pow(self.k - 1);
            let t = self.o.pow_mod(x, &ord_u1, &self.modulus);
            // t^-1 = t^(q - 2) (t has order dividing q - 1 mod P^k)
            let tinv = self.o.pow_mod(&t, &(&qm1 - BigInt::one()).max(BigInt::zero()), &self.modulus);
            let w = self.o.mul_mod(x, &tinv, &self.modulus);
            let e = self.log_u1(&w)?;
            let n = e.len();
            for (idx, &t) in self.wild_keep.iter().enumerate() {
                let c: BigInt = (0..n).map(|r| &e[r] * &self.wild_v[r][t]).sum();
                out.push(c.mod_floor(&self.wild_inv[idx]));
            }
        }
        Ok(out)
    }
}

fn extended_gcd(a: &BigInt, b: &BigInt) -> (BigInt, BigInt, BigInt) {
    if b.is_zero() {
        return (a.clone(), BigInt::one(), BigInt::zero());
    }
    let (g, x, y) = extended_gcd(b, &a.mod_floor(b));
    let q = a.div_floor(b);
    (g, y.clone(), x - q * y)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::nf::order::maximal_order;

    fn poly(c: &[i64]) -> Vec<BigInt> {
        c.iter().map(|&x| BigInt::from(x)).collect()
    }

    fn elements(n: usize, count: usize, seed: u64) -> Vec<Vec<BigInt>> {
        let mut s = seed;
        let mut out = vec![];
        while out.len() < count {
            let v: Vec<BigInt> = (0..n).map(|_| {
                s = s.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
                BigInt::from(((s >> 33) % 61) as i64 - 30)
            }).collect();
            out.push(v);
        }
        out
    }

    /// The order of the group is (q - 1) q^(k-1); log is a homomorphism
    /// onto the product of the cyclic factors, and two units with the
    /// same log agree mod P^k.
    fn check(f: &[i64], p: u64, k: u32) -> Vec<Vec<BigInt>> {
        let f = poly(f);
        let (o, _) = maximal_order(&f).unwrap();
        let dk = o.disc().unwrap();
        let primes = crate::nf::prime::decompose(&o, &dk, p).unwrap();
        let mut all = vec![];
        for pr in &primes {
            let u = UnitsModPk::new(&o, pr, k).unwrap();
            let inv = u.invariants();
            let order: BigInt = inv.iter().product();
            let q = BigInt::from(p).pow(pr.f);
            assert_eq!(order, (&q - BigInt::one()) * q.pow(k - 1));
            let xs: Vec<_> = elements(o.n, 80, p * 7 + k as u64).into_iter().filter(|x| !u.residue(x).iter().all(|&c| c == 0)).collect();
            let logs: Vec<_> = xs.iter().map(|x| u.log(x).unwrap()).collect();
            for i in 0..xs.len() {
                let j = (i + 1) % xs.len();
                let prod = o.mul(&xs[i], &xs[j]);
                let lp = u.log(&prod).unwrap();
                let sum: Vec<BigInt> = logs[i].iter().zip(&logs[j]).zip(&inv).map(|((a, b), d)| (a + b).mod_floor(d)).collect();
                assert_eq!(lp, sum, "log is not a homomorphism");
                // equal logs: x_i / x_j = 1 mod P^k
                if logs[i] == logs[j] {
                    let xinv = o.pow_mod(&xs[j], &(order.clone() - BigInt::one()), &u.modulus);
                    let r = o.mul_mod(&xs[i], &xinv, &u.modulus);
                    let d: Vec<BigInt> = r.iter().zip(o.one()).map(|(a, b)| a - b).collect();
                    assert!(u.valuation_capped(&d, k) >= k, "equal logs but different mod P^k");
                }
            }
            // the logs of generators of a cyclic factor cover it (onto): a
            // power of the primitive root has log = its exponent
            let g3 = o.pow_mod(&u.gamma, &BigInt::from(3), &u.modulus);
            // (coordinate 0 is the tame factor when q > 2; its order q - 1
            // exceeds 3 when q > 4)
            if q > BigInt::from(4) {
                assert_eq!(u.log(&g3).unwrap()[0], BigInt::from(3));
            }
            all.push(inv);
        }
        all
    }

    #[test]
    fn structure() {
        // Q(i) at 2 (e = 2): (O/P^k)^* for k = 1..6
        for k in 1..7 {
            check(&[1, 0, 1], 2, k);
        }
        // Q(i) at 5 (split) and 3 (inert), k = 1..4
        for k in 1..5 {
            check(&[1, 0, 1], 5, k);
            check(&[1, 0, 1], 3, k);
        }
        // Q(cbrt 2) at 3 (e = 3), Q(zeta_3) at 3, x^4 - 2 at 2
        for k in 1..6 {
            check(&[-2, 0, 0, 1], 3, k);
            check(&[1, 1, 1], 3, k);
            check(&[-2, 0, 0, 0, 1], 2, k);
        }
        // Z[i] mod (1+i)^5 = 2^2 (1+i): (Z[i]/(1+i)^5)^* has order 16
        let inv = &check(&[1, 0, 1], 2, 5)[0];
        let order: BigInt = inv.iter().product();
        assert_eq!(order, BigInt::from(16));
    }

    /// A primitive root at a large prime (x^2 - 371282 at 185641, k = 1):
    /// the group is cyclic of order 185640.
    #[test]
    fn large_prime_primitive_root() {
        let f = poly(&[-371282, 0, 1]);
        let (o, _) = maximal_order(&f).unwrap();
        let dk = o.disc().unwrap();
        for pr in &crate::nf::prime::decompose(&o, &dk, 185641).unwrap() {
            let u = UnitsModPk::new(&o, pr, 1).unwrap();
            let order: BigInt = u.invariants().iter().product();
            assert_eq!(order, BigInt::from(185640u32));
        }
    }

    /// Agreement with localunits: the number of invariants divisible by m
    /// is dim (O_P^* / O_P^{*m}), one less than the local power classes'
    /// dimension (whose first coordinate is the valuation); k past
    /// e p / (p - 1) when p = m, so that U_k lies in U_1^p.
    #[test]
    fn agrees_with_local_power_classes() {
        for (f, p, m) in [(vec![1, 0, 1], 2u64, 2u64), (vec![-2, 0, 1], 2, 2), (vec![-2, 0, 0, 0, 1], 2, 2), (vec![-2, 0, 0, 1], 3, 3),
                          (vec![1, 1, 1], 3, 3), (vec![1, 0, 1], 5, 2), (vec![1, 0, 1], 13, 3), (vec![1, 0, 1], 7, 3), (vec![1, 0, 1], 5, 3)] {
            let f = poly(&f);
            let (o, _) = maximal_order(&f).unwrap();
            let dk = o.disc().unwrap();
            for pr in &crate::nf::prime::decompose(&o, &dk, p).unwrap() {
                let k = if p == m { pr.e * (p as u32) / (p as u32 - 1) + 2 } else { 1 };
                let u = UnitsModPk::new(&o, pr, k).unwrap();
                let divisible = u.invariants().iter().filter(|d| (*d % BigInt::from(m)).is_zero()).count();
                let lc = crate::nf::localunits::LocalPowerClasses::new(&o, pr, m).unwrap();
                assert_eq!(divisible + 1, lc.dim(), "f = {:?}, p = {}, m = {}", f, p, m);
            }
        }
    }
}
