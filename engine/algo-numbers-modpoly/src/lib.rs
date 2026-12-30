//! The classical modular polynomial Phi_l(X, Y) for a prime l: the integer polynomial with
//! Phi_l(X, j(z)) = (X - j(lz)) prod_(b mod l) (X - j((z + b)/l)), symmetric, of degree l + 1 in each variable.
//!
//! Method (SPEC.md): q-expansions modulo primes p = c 2^k + 1 near 2^62 (A. Enge, Math. Comp. 78 (2009), section 2.2), then Chinese
//! remainders up to the proved height 6 l log l + 18 l (R. Bröker, A. V. Sutherland, Ramanujan J. 22 (2010), Corollary 9). Before it is
//! returned, the answer is tested by its symmetry and by Kronecker's congruence (X^l - Y)(X - Y^l) mod l.
//!
//! There is no limit on l but memory: [`need_bytes`] estimates it. The caller's `stop` is asked at every product of series.

use num_traits::{One, Zero};
use sagebrush_bigint::nmod::{is_prime, Modulus};
use sagebrush_bigint::ntt::{mul_mod_in, LocalTables};
pub use sagebrush_bigint::{BigInt, Sign};

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Error {
    /// The level isn't a prime number.
    NotPrime,
    /// More memory than the caller has, by [`need_bytes`].
    TooLarge,
    /// An identity that must hold failed: a bug. Nothing is returned then.
    Internal(&'static str),
    /// `stop` said so.
    Stopped,
}

/// Whether the caller wants the computation to end.
pub type Stop<'a> = &'a dyn Fn() -> bool;

fn poll(stop: Stop) -> Result<(), Error> {
    if stop() { Err(Error::Stopped) } else { Ok(()) }
}

/// Place of the coefficient of X^a Y^b, a >= b, in the list that [`modular_polynomial`] returns.
pub fn place(a: usize, b: usize) -> usize {
    a * (a + 1) / 2 + b
}

/// log of the largest coefficient is at most this (Bröker and Sutherland, Corollary 9), with 1 more for the rounding here.
fn height(l: u64) -> f64 {
    let x = l as f64;
    6.0 * x * x.ln() + 18.0 * x + 1.0
}

/// Every prime used is above 2^61: so many of them have a product above 2 e^height.
fn primes_needed(l: u64) -> u64 {
    ((height(l) / std::f64::consts::LN_2 + 2.0) / 61.0).ceil() as u64
}

/// What Phi_l needs, in bytes, about (an estimate; None: more than 2^64).
pub fn need_bytes(l: u64) -> Option<u64> {
    let coefficients = l.checked_add(2)?.checked_mul(l.checked_add(3)?)? / 2;
    let residues = coefficients.checked_mul(primes_needed(l))?.checked_mul(8)?;
    let terms = l.checked_mul(l)?.checked_add(l + 1)?.checked_mul(2)?.checked_next_power_of_two()?;
    // the residues, the numbers made from them, and tables and buffers for one product of series
    residues.checked_mul(2)?.checked_add(coefficients.checked_mul(64)?)?.checked_add(terms.checked_mul(80)?)
}

/// The product of a and b, first n terms.
fn mul(a: &[u64], b: &[u64], n: usize, m: &Modulus, t: &LocalTables, stop: Stop) -> Result<Vec<u64>, Error> {
    poll(stop)?;
    let mut c = mul_mod_in(&a[..a.len().min(n)], &b[..b.len().min(n)], m, t);
    c.resize(n, 0);
    Ok(c)
}

/// 1/a to n terms, a_0 = 1, by Newton's iteration g <- g (2 - a g).
fn inverse(a: &[u64], n: usize, m: &Modulus, t: &LocalTables, stop: Stop) -> Result<Vec<u64>, Error> {
    let (mut g, mut k) = (vec![1], 1);
    while k < n {
        k = (2 * k).min(n);
        let mut r = mul(a, &g, k, m, t, stop)?;
        r.iter_mut().for_each(|x| *x = m.neg(*x));
        r[0] = m.add(r[0], 2);
        g = mul(&g, &r, k, m, t, stop)?;
    }
    Ok(g)
}

/// q j(q) = E4^3 / prod (1 - q^i)^24, n terms. sigma_3 has values below n^4, reduced as they are summed.
fn q_j(n: usize, m: &Modulus, t: &LocalTables, stop: Stop) -> Result<Vec<u64>, Error> {
    let mut e4 = vec![0u64; n];
    for d in 1..n {
        if d % 1024 == 0 {
            poll(stop)?;
        }
        let cube = m.reduce_u128((d as u128).pow(3));
        for k in (d..n).step_by(d) {
            e4[k] = m.add(e4[k], cube);
        }
    }
    e4.iter_mut().for_each(|x| *x = m.mul(*x, 240));
    e4[0] = 1;
    let square = mul(&e4, &e4, n, m, t, stop)?;
    let top = mul(&square, &e4, n, m, t, stop)?;
    // Jacobi: prod (1 - q^i)^3 = sum (-1)^i (2 i + 1) q^(i (i + 1) / 2); its 8th power
    let mut eta = vec![0u64; n];
    for i in (0..).take_while(|i| i * (i + 1) / 2 < n) {
        let x = 2 * i as u64 + 1;
        eta[i * (i + 1) / 2] = if i % 2 == 0 { x } else { m.neg(x) };
    }
    for _ in 0..3 {
        eta = mul(&eta, &eta, n, m, t, stop)?;
    }
    mul(&top, &inverse(&eta, n, m, t, stop)?, n, m, t, stop)
}

/// Phi_l mod the prime p of `m`: the coefficients of X^a Y^b as rows a = 0..=l+1 of b = 0..=l+1.
fn modulo(l: usize, m: &Modulus, t: &LocalTables, stop: Stop) -> Result<Vec<Vec<u64>>, Error> {
    let n = l * l + l + 1;
    let j = q_j(n, m, t, stop)?;
    // s[r]: the sum of the r-th powers of the l conjugates j((z + b)/l) = l times the terms of j^r whose exponent is a multiple of l
    // (Enge, (2.1)); entry i belongs to q^(i - 1), i <= l + 1. Entry i of `power` belongs to q^(i - r).
    let mut s = vec![vec![]];
    let mut power = j.clone();
    for r in 1..=l {
        if r > 1 {
            power = mul(&power, &j, n, m, t, stop)?;
        }
        let term = |i: usize| (l * i + r).checked_sub(l).map_or(0, |k| m.mul(l as u64, power[k]));
        s.push((0..l + 2).map(term).collect::<Vec<u64>>());
    }
    // the elementary symmetric functions by Newton's relation (Enge, (2.2)): e_r = (1/r) sum_(k = 1..r) (-1)^(k+1) s_k e_(r-k);
    // entries as in s
    let mut e = vec![vec![0u64; l + 2]];
    e[0][1] = 1;
    for r in 1..=l {
        poll(stop)?;
        // entry i of a sum belongs to q^(i - 2); products are below 2^124, so 8 fit beside a reduced one
        let mut sum = [vec![0u128; l + 3], vec![0u128; l + 3]];
        for k in 1..=r {
            let to = &mut sum[(k + 1) % 2];
            for (a, &x) in s[k].iter().enumerate().filter(|x| *x.1 != 0) {
                for (to, &y) in to[a..].iter_mut().zip(&e[r - k]) {
                    *to += x as u128 * y as u128;
                    if *to >> 127 != 0 {
                        *to = m.reduce_u128(*to) as u128;
                    }
                }
            }
        }
        let by = m.inv(r as u64).ok_or(Error::Internal("r isn't invertible"))?;
        let v: Vec<u64> = (0..l + 3).map(|i| m.mul(by, m.sub(m.reduce_u128(sum[0][i]), m.reduce_u128(sum[1][i])))).collect();
        if v[0] != 0 {
            return Err(Error::Internal("a term below q^-1 in a symmetric function of the conjugates"));
        }
        e.push(v[1..].to_vec());
    }
    // the powers (q j)^d, d <= l + 1, as far as exponents <= 0 of j^d go
    let mut powers = vec![vec![0u64; l + 2]];
    powers[0][0] = 1;
    for d in 1..=l + 1 {
        let next = mul(&powers[d - 1], &j[..l + 2], l + 2, m, t, stop)?;
        powers.push(next);
    }
    // the coefficient of X^(l + 1 - r) in prod (X - f_b) (X - j(lz)) is c_r - j(lz) c_(r-1), c_r = (-1)^r e_r; its terms q^-(l + 1) to
    // q^0 (entry i: q^(i - l - 1)) give it as a polynomial in j
    let mut rows = vec![vec![]; l + 2];
    let c = |r: usize, i: usize| if r % 2 == 0 { e[r][i] } else { m.neg(e[r][i]) };
    for r in 0..=l + 1 {
        poll(stop)?;
        let mut v = vec![0u64; l + 2];
        if r <= l {
            (v[l], v[l + 1]) = (c(r, 0), c(r, 1));
        }
        if r > 0 {
            // j(lz) = j_0 q^-l + j_1 + j_2 q^l + ...
            for (h, &x) in j[..3].iter().enumerate() {
                for i in 0..l + 2 {
                    // exponent l (h - 1) + (i - 1), as an entry: + l + 1
                    let at = l * h + i;
                    if at <= l + 1 {
                        v[at] = m.sub(v[at], m.mul(x, c(r - 1, i)));
                    }
                }
            }
        }
        let mut row = vec![0u64; l + 2];
        for d in (0..=l + 1).rev() {
            let from = l + 1 - d;
            let x = v[from];
            row[d] = x;
            if x != 0 {
                for (v, &p) in v[from..].iter_mut().zip(&powers[d]) {
                    *v = m.sub(*v, m.mul(x, p));
                }
            }
        }
        rows[l + 1 - r] = row;
    }
    Ok(rows)
}

/// The next prime c 2^k + 1 below `p`, with a number that isn't a square modulo it (its odd powers have the 2-part of p - 1 in their
/// order, which is all that a transform needs of a "primitive root").
fn next_prime(mut p: u64, k: u32, stop: Stop) -> Result<(u64, u64), Error> {
    loop {
        poll(stop)?;
        p -= 1 << k;
        if p <= 1 << 61 {
            return Err(Error::TooLarge);
        }
        if is_prime(p) {
            let m = Modulus::new(p);
            let g = (2..p).find(|&g| m.pow(g, (p - 1) / 2) == p - 1);
            return g.map(|g| (p, g)).ok_or(Error::Internal("no non-square"));
        }
    }
}

/// Phi_l for a prime l: the coefficients of X^a Y^b for a >= b, at [`place`]`(a, b)`, a <= l + 1 (the others follow by symmetry).
/// `memory` is what the caller has, in bytes.
pub fn modular_polynomial(l: u64, memory: u64, stop: Stop) -> Result<Vec<BigInt>, Error> {
    if !is_prime(l) {
        return Err(Error::NotPrime);
    }
    if need_bytes(l).is_none_or(|b| b > memory) {
        return Err(Error::TooLarge);
    }
    let size = usize::try_from(l).map_err(|_| Error::TooLarge)?;
    let longest = 2 * (size * size + size + 1);
    let k = longest.next_power_of_two().trailing_zeros();
    let count = place(size + 1, size + 1) + 1;
    let (mut p, mut primes, mut residues) = (((1u64 << 62) >> k << k) + 1, vec![], vec![]);
    for _ in 0..primes_needed(l) {
        let g;
        (p, g) = next_prime(p, k, stop)?;
        let m = Modulus::new(p);
        let rows = modulo(size, &m, &LocalTables::with_root(&m, g, longest), stop)?;
        let mut half = Vec::with_capacity(count);
        for a in 0..size + 2 {
            for b in 0..=a {
                if rows[a][b] != rows[b][a] {
                    return Err(Error::Internal("not symmetric"));
                }
                half.push(rows[a][b]);
            }
        }
        primes.push(m);
        residues.push(half);
    }
    let answer = remainders(&primes, &residues, count, stop)?;
    kronecker(size, &answer)?;
    Ok(answer)
}

/// The numbers of absolute value below P/2, P the product of the primes, with these residues: sum_i (r_i / (P/p_i) mod p_i) P/p_i mod P.
fn remainders(primes: &[Modulus], residues: &[Vec<u64>], count: usize, stop: Stop) -> Result<Vec<BigInt>, Error> {
    let product = primes.iter().fold(BigInt::one(), |a, m| a * BigInt::from(m.n));
    let half = &product >> 1usize;
    let mut parts = vec![];
    for m in primes {
        poll(stop)?;
        let rest = &product / BigInt::from(m.n);
        let r = u64::try_from(&rest % BigInt::from(m.n)).map_err(|_| Error::Internal("a residue"))?;
        parts.push((rest, m.inv(r).ok_or(Error::Internal("equal primes"))?));
    }
    let mut answer = Vec::with_capacity(count);
    for i in 0..count {
        if i % 64 == 0 {
            poll(stop)?;
        }
        let mut sum = BigInt::zero();
        for ((m, r), (rest, by)) in primes.iter().zip(residues).zip(&parts) {
            sum += rest * BigInt::from(m.mul(r[i], *by));
        }
        sum = sum % &product;
        if sum > half {
            sum -= &product;
        }
        answer.push(sum);
    }
    Ok(answer)
}

/// Kronecker: Phi_l = (X^l - Y)(X - Y^l) = X^(l+1) - X^l Y^l - X Y + Y^(l+1) mod l.
fn kronecker(l: usize, phi: &[BigInt]) -> Result<(), Error> {
    let level = BigInt::from(l as u64);
    for a in 0..l + 2 {
        for b in 0..=a {
            let want: i64 = match (a, b) {
                (a, 0) if a == l + 1 => 1,
                (a, b) if (a == l && b == l) || (a, b) == (1, 1) => -1,
                _ => 0,
            };
            if !((&phi[place(a, b)] - BigInt::from(want)) % &level).is_zero() {
                return Err(Error::Internal("Kronecker's congruence"));
            }
        }
    }
    Ok(())
}
