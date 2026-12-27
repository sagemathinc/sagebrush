//! Conjugacy orbits and ordinary irreducibles by modular class algebra
//! (Burnside–Dixon). No floating point eigenvalue or rounding decisions.
use crate::{Group, Perm};
use num_integer::{Integer, Roots};
use num_traits::ToPrimitive;
use sagebrush_interrupt::check;
use sagebrush_ledger::{reserve, Reservation};
use std::collections::HashMap;

fn elements(g: &Group) -> Result<(Reservation, Vec<Perm>), String> {
    let n = g.order().to_u64().unwrap_or(u64::MAX);
    let bytes = n.saturating_mul(192 + 16 * g.n as u64);
    let guard = reserve("permutation group enumeration", bytes).map_err(|e| e.to_string())?;
    Ok((guard, g.chain.elements()))
}

/// Test the generators only. Inclusion of a conjugate of a finite subgroup
/// implies equality. Retain generators, not the full list of solutions.
pub fn stabilizing(g: &Group, h: &Group, normalize: bool) -> Result<Vec<Perm>, String> {
    if g.n != h.n {
        return Err("different permutation domains".into());
    }
    let (_guard, mut all) = elements(g)?;
    all.sort_unstable();
    // The generator of a cyclic subgroup belongs to both stabilizers.
    let mut out = if h.gens.len() == 1 && g.contains(&h.gens[0]) { h.clone() } else { Group::trivial(g.n) };
    for x in all {
        check();
        if h.gens.iter().all(|y| if normalize { h.contains(&y.conj(&x)) } else { x.mul(y) == y.mul(&x) }) && !out.contains(&x) {
            out.gens.push(x);
            out = Group::new(g.n, out.gens)?;
        }
    }
    Ok(out.gens)
}

pub struct Classes {
    _guard: Reservation,
    index: HashMap<Perm, usize>,
    orbits: Vec<Vec<Perm>>,
}

impl Classes {
    pub fn new(g: &Group, natural: bool) -> Result<Self, String> {
        let (guard, mut all) = elements(g)?;
        all.sort_unstable();
        let mut index = HashMap::with_capacity(all.len());
        let mut orbits = vec![];
        for x in all {
            if index.contains_key(&x) {
                continue;
            }
            let mut orbit = vec![x.clone()];
            index.insert(x, orbits.len());
            let mut i = 0;
            while i < orbit.len() {
                check();
                for s in &g.gens {
                    let y = orbit[i].conj(s);
                    if index.insert(y.clone(), orbits.len()).is_none() {
                        orbit.push(y);
                    }
                }
                i += 1;
            }
            orbits.push(orbit);
        }
        // Natural symmetric/alternating actions: cycles on consecutive
        // points, in partition order. The split partner swaps the last two.
        if natural {
            for orbit in &mut orbits {
                let mut a = Vec::new();
                for len in orbit[0].cycle_type() {
                    let i = a.len() as u32;
                    a.extend(i + 1..i + len as u32);
                    a.push(i);
                }
                let mut rep = Perm(a);
                if index.get(&rep) != index.get(&orbit[0]) && g.n >= 2 {
                    let mut t = Perm::identity(g.n);
                    t.0.swap(g.n - 2, g.n - 1);
                    rep = rep.conj(&t);
                }
                if let Some(i) = orbit.iter().position(|x| x == &rep) {
                    orbit.swap(0, i);
                }
            }
            orbits.sort_by_key(|o| (o[0].cycle_type(), o[0].clone()));
            for (i, orbit) in orbits.iter().enumerate() {
                for x in orbit {
                    index.insert(x.clone(), i);
                }
            }
        }
        Ok(Self { _guard: guard, index, orbits })
    }

    pub fn summary(&self) -> Vec<(&Vec<u32>, usize)> {
        self.orbits.iter().map(|o| (&o[0].0, o.len())).collect()
    }

    pub fn locate(&self, x: &Perm) -> Result<usize, String> {
        self.index.get(x).copied().ok_or("not a member of the group".into())
    }

    pub fn orbit(&self, x: &Perm) -> Result<&[Perm], String> {
        Ok(&self.orbits[self.locate(x)?])
    }

    // For an abelian group all representations have dimension one.
    // Extend the dual across each cyclic quotient <H,g>/H of order m:
    // the m choices for chi(g) are the m-th roots of chi(g^m).
    // Use exponents modulo n, then convert to roots of order |x|.
    fn linear_characters(&self) -> Vec<Vec<Vec<u64>>> {
        let n = self.orbits.len();
        let mut seen = vec![false; n];
        seen[0] = true;
        let mut subgroup = vec![0];
        let mut rows = vec![vec![0; n]];
        for (i, o) in self.orbits.iter().enumerate() {
            if seen[i] {
                continue;
            }
            let mut a = o[0].clone();
            let mut steps = vec![];
            while !seen[self.index[&a]] {
                check();
                steps.push(subgroup.iter().map(|&j| self.index[&a.mul(&self.orbits[j][0])]).collect::<Vec<_>>());
                a = a.mul(&o[0]);
            }
            let end = self.index[&a];
            let m = steps.len() + 1;
            let mut extended = vec![];
            for row in rows {
                check();
                for j in 0..m {
                    let angle = (row[end] + j * n) / m;
                    let mut new = row.clone();
                    for (k, coset) in steps.iter().enumerate() {
                        for (&x, &y) in subgroup.iter().zip(coset) {
                            new[y] = (row[x] + (k + 1) * angle) % n;
                        }
                    }
                    extended.push(new);
                }
            }
            rows = extended;
            for x in steps.into_iter().flatten() {
                seen[x] = true;
                subgroup.push(x);
            }
        }
        let strides: Vec<_> = self.orbits.iter().map(|o| n / o[0].order().to_usize().unwrap()).collect();
        rows.into_iter().map(|r| r.into_iter().zip(&strides).map(|(a, b)| vec![(a / b) as u64]).collect()).collect()
    }

    /// Each entry is a multiset of exponents of the primitive root of
    /// order |g|. This also represents the restrictions to <g>.
    pub fn characters(&self) -> Result<Vec<Vec<Vec<u64>>>, String> {
        let k = self.orbits.len();
        let n = self.index.len() as u64;
        let _guard = reserve("class algebra and character values", (k as u64).saturating_pow(2).saturating_mul(320 + 16 * n.sqrt()))
            .map_err(|e| e.to_string())?;
        if k as u64 == n {
            return Ok(self.linear_characters());
        }
        let mut powers = vec![];
        let mut exponent = 1;
        for orbit in &self.orbits {
            let mut indices = vec![0];
            let mut x = orbit[0].clone();
            while !x.is_identity() {
                check();
                indices.push(self.index[&x]);
                x = x.mul(&orbit[0]);
            }
            exponent = (indices.len() as u64).lcm(&exponent);
            powers.push(indices);
        }
        let (p, root) = splitting_field(n, exponent)?;
        let mut unit = vec![0; k];
        unit[0] = 1;
        let mut parts = vec![unit];
        let mut order: Vec<_> = (1..k).collect();
        order.sort_by_key(|&i| self.orbits[i].len());
        for i in order {
            if parts.len() == k {
                break;
            }
            // Matrix of multiplication by the i-th class sum. Count
            // x*y=z for ONE target z per class, not all pairs in G^2.
            let mut a = vec![vec![0; k]; k];
            for x in &self.orbits[i] {
                check();
                let inv = x.inv();
                for (r, o) in self.orbits.iter().enumerate() {
                    a[r][self.index[&inv.mul(&o[0])]] += 1;
                }
            }
            let mut next = vec![];
            for part in parts {
                split(part, &a, p, &mut next)?;
            }
            parts = next;
        }
        if parts.len() != k {
            return Err("incomplete class algebra splitting".into());
        }
        let mut rows = vec![];
        for v in parts {
            // A joint eigenline is proportional to the central primitive
            // idempotent: coefficients chi(g^-1) / chi(1) after normalizing.
            let scale = pow(v[0], p - 2, p);
            let t: Vec<_> = powers.iter().map(|b| v[*b.last().unwrap()] * scale % p).collect();
            let norm = (0..k).fold(0, |s, j| (s + t[j] * v[j] % p * (self.orbits[j].len() as u64 % p)) % p);
            let square = n % p * pow(norm * scale % p, p - 2, p) % p;
            let d = (1..=n.sqrt()).find(|x| x * x % p == square).ok_or("invalid character degree")?;
            let mut row = vec![];
            for b in &powers {
                check();
                // Invert the cyclic Fourier transform. Multiplicities
                // are in [0,d], hence their residues lift uniquely.
                let m = b.len() as u64;
                let step = pow(root, exponent / m, p);
                let factor = d * pow(m % p, p - 2, p) % p;
                let mut z = 1;
                let mut spectrum = vec![];
                for j in 0..m {
                    check();
                    let s = b.iter().fold(0, |s, &l| (s * z + t[l]) % p) * z % p;
                    let count = s * factor % p;
                    if count + spectrum.len() as u64 > d {
                        return Err("invalid character lift".into());
                    }
                    spectrum.extend(std::iter::repeat_n(j, count as usize));
                    if spectrum.len() as u64 == d {
                        break;
                    }
                    z = z * step % p;
                }
                if spectrum.len() as u64 != d {
                    return Err("incomplete character lift".into());
                }
                row.push(spectrum);
            }
            rows.push(row);
        }
        Ok(rows)
    }
}

fn pow(mut a: u64, mut b: u64, p: u64) -> u64 {
    let mut r = 1;
    while b != 0 {
        if b & 1 != 0 {
            r = r * a % p;
        }
        a = a * a % p;
        b >>= 1;
    }
    r
}

// p > 2 sqrt(n) makes degree recovery unique even up to sign.
// p fits a word whose products and multiply-adds fit u64.
fn splitting_field(n: u64, e: u64) -> Result<(u64, u64), String> {
    let mut p = 2 * n.sqrt() / e * e + 1;
    while p <= 2 * n.sqrt() || (2..=p.sqrt()).any(|i| p % i == 0) {
        check();
        p += e;
        if p > u32::MAX as u64 {
            return Err("splitting prime exceeds word arithmetic".into());
        }
    }
    let mut factors = vec![];
    let mut rest = e;
    for q in 2..=e.sqrt() {
        if rest % q == 0 {
            factors.push(q);
            while rest % q == 0 {
                rest /= q;
            }
        }
    }
    if rest > 1 {
        factors.push(rest);
    }
    for a in 1..p {
        check();
        let z = pow(a, (p - 1) / e, p);
        if factors.iter().all(|q| pow(z, e / q, p) != 1) {
            return Ok((p, z));
        }
    }
    Err("no splitting root".into())
}

// Split the sum v of primitive components by one class sum A. The
// minimal relation on v, Av, ... is square-free (split semisimple
// algebra). For each root r, (f/(X-r))(A)v retains just its r-component.
fn split(v: Vec<u64>, a: &[Vec<u64>], p: u64, out: &mut Vec<Vec<u64>>) -> Result<(), String> {
    let k = v.len();
    let mut basis: Vec<(usize, Vec<u64>)> = vec![];
    let mut seq = vec![v];
    let f = loop {
        check();
        let v = seq.last().unwrap();
        let mut w = v.clone();
        w.resize(k + seq.len(), 0);
        *w.last_mut().unwrap() = 1;
        for (i, b) in &basis {
            let c = p - w[*i];
            for (x, y) in w.iter_mut().zip(b) {
                *x = (*x + c * y) % p;
            }
        }
        let Some(i) = w[..k].iter().position(|&x| x != 0) else { break w.split_off(k) };
        let inv = pow(w[i], p - 2, p);
        for x in &mut w {
            *x = *x * inv % p;
        }
        basis.push((i, w));
        seq.push(a.iter().map(|row| row.iter().zip(v).fold(0, |s, (x, y)| (s + x * y) % p)).collect());
    };
    if f.len() == 2 {
        out.push(seq.swap_remove(0));
        return Ok(());
    }
    let mut remaining = f.len() - 1;
    for r in 0..p {
        check();
        if f.iter().rev().fold(0, |c, x| (c * r + x) % p) != 0 {
            continue;
        }
        let mut q = vec![0; k];
        let mut c = 1;
        for i in (0..f.len() - 1).rev() {
            for (x, y) in q.iter_mut().zip(&seq[i]) {
                *x = (*x + c * y) % p;
            }
            c = (c * r + f[i]) % p;
        }
        out.push(q);
        remaining -= 1;
        if remaining == 0 {
            return Ok(());
        }
    }
    Err("class polynomial did not split".into())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::named::*;

    #[test]
    fn degrees_and_classes() {
        for (g, want) in [
            (symmetric(1).unwrap(), vec![1]),
            (cyclic(32).unwrap(), vec![1; 32]),
            (dihedral(6).unwrap(), vec![1, 1, 1, 1, 2, 2]),
            (alternating(5).unwrap(), vec![1, 3, 3, 4, 5]),
            (mathieu(11).unwrap(), vec![1, 10, 10, 10, 11, 16, 16, 44, 45, 55]),
            (mathieu(12).unwrap(), vec![1, 11, 11, 16, 16, 45, 54, 55, 55, 55, 66, 99, 120, 144, 176]),
        ] {
            let c = Classes::new(&g, false).unwrap();
            assert_eq!(c.summary().iter().map(|(_, n)| n).sum::<usize>(), g.order().to_usize().unwrap());
            let mut degrees: Vec<_> = c.characters().unwrap().iter().map(|r| r[0].len()).collect();
            degrees.sort();
            assert_eq!(degrees, want);
        }
    }

    #[test]
    fn powers_and_stabilizers() {
        let g = symmetric(4).unwrap();
        let h = Group::new(4, vec![Perm::from_cycles(4, &[vec![0, 1, 2]]).unwrap()]).unwrap();
        for (normalize, n) in [(false, 3u32), (true, 6)] {
            let gens = stabilizing(&g, &h, normalize).unwrap();
            assert_eq!(Group::new(4, gens).unwrap().order(), n.into());
        }
        let mut t = Classes::new(&h, false).unwrap().characters().unwrap();
        t.sort();
        assert_eq!(t[1], vec![vec![0], vec![1], vec![2]]);
        assert_eq!(t[2], vec![vec![0], vec![2], vec![1]]);
    }
}
