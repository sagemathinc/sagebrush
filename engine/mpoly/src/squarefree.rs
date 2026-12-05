//! Squarefree decomposition by the gcd recurrence of Yun, using all the
//! partial derivatives to handle factors in different sets of variables.

use crate::order::{Order, Packing};
use crate::{Coeffs, QPoly, ZPoly, divexact_q, gcd, rdense, reserve_dense};
use num_integer::Integer;
use num_traits::{One, Signed, ToPrimitive};
use sagebrush_arith::nmod_poly as up;
use sagebrush_bigint::{BigInt, nmod::Modulus};
use std::collections::BTreeMap;

fn constant(f: &QPoly) -> bool {
    f.num.exps.first().is_none_or(|&w| w == 0)
}

fn one(n: usize, p: u64) -> QPoly {
    let num = ZPoly { n, bits: 1, exps: vec![0], coeffs: Coeffs::Small(vec![1]) };
    QPoly { num, den: BigInt::one(), p }
}

fn derivative(f: &QPoly, i: usize) -> QPoly {
    if f.p == 0 {
        return QPoly::from_z(crate::factor::derivative(&f.num, i));
    }
    let z = &f.num;
    let md = Modulus::new(f.p);
    let step = 1 << z.shift(i);
    let (exps, coeffs) = z.exps.iter().enumerate().filter_map(|(j, &w)| {
        let d = md.mul(z.exp(w, i) % f.p, z.coeffs.big(j).to_u64().unwrap());
        (d != 0).then(|| (w - step, d as i64))
    }).unzip();
    QPoly { num: ZPoly { n: z.n, bits: z.bits, exps, coeffs: Coeffs::Small(coeffs) },
            den: BigInt::one(), p: f.p }
}

fn exact(a: &QPoly, b: &QPoly) -> Result<QPoly, String> {
    divexact_q(a, b)?.ok_or_else(|| "squarefree decomposition: gcd does not divide".into())
}

type Terms = Vec<(Vec<u64>, u64)>;

fn modular_terms(z: &ZPoly, prime: u64) -> Terms {
    let modulus = BigInt::from(prime);
    z.exps.iter().enumerate().map(|(i, &w)| {
        let c = match &z.coeffs {
            Coeffs::Small(cs) => cs[i].rem_euclid(prime as i64) as u64,
            Coeffs::Big(cs) => cs[i].mod_floor(&modulus).to_u64().unwrap(),
        };
        (z.unpack(w), c)
    }).collect()
}

fn points(state: &mut u64, n: usize, modulus: u64) -> Vec<u64> {
    (0..n).map(|_| {
        *state ^= *state << 13;
        *state ^= *state >> 7;
        *state ^= *state << 17;
        *state % modulus
    }).collect()
}

fn projection(terms: &Terms, i: usize, degree: u64, at: &[u64], md: &Modulus) -> Vec<u64> {
    let mut u = vec![0; degree as usize + 1];
    for (e, a) in terms {
        let mut c = *a;
        for (j, &k) in e.iter().enumerate() {
            if i != j && k > 0 {
                c = md.mul(c, md.pow(at[j], k));
            }
        }
        let k = e[i] as usize;
        u[k] = md.add(u[k], c);
    }
    u
}

/// Degree-preserving projections bound the gcd's degree in each variable.
/// A candidate attaining those bounds and dividing both inputs is the gcd.
fn kronecker(a: &QPoly, b: &QPoly, da: &[u64], db: &[u64]) -> Option<QPoly> {
    let p = if a.p == 0 { 998244353 } else { a.p };
    let md = Modulus::new(p);
    let n = da.len();
    let attempts = if a.p == 0 { 1 } else { 6 };
    let mut rng = 0x2545F4914F6CDD1Du64;
    let mut bounds: Vec<_> = da.iter().zip(db).map(|(&d, &e)| d.min(e)).collect();
    let slots = da.iter().chain(db).copied().max().unwrap_or(0).saturating_add(1);
    let _projection = reserve_dense("squarefree gcd projections", slots, 8 * 64).ok()?;
    let aa = modular_terms(&a.num, p);
    let bb = modular_terms(&b.num, p);
    for (i, bound) in bounds.iter_mut().enumerate() {
        for _ in 0..attempts {
            if *bound == 0 {
                break;
            }
            let at = points(&mut rng, n, p);
            let u = projection(&aa, i, da[i], &at, &md);
            let v = projection(&bb, i, db[i], &at, &md);
            if *u.last()? != 0 && *v.last()? != 0 {
                *bound = (*bound).min((up::gcd(&u, &v, &md).len() - 1) as u64);
            }
        }
    }
    if bounds.iter().all(|&d| d == 0) {
        return Some(one(n, a.p));
    }

    let mut span = 1u64;
    let mut strides = vec![0; n];
    for i in (0..n).rev() {
        if bounds[i] != 0 {
            strides[i] = span;
            span = span.checked_mul(bounds[i].checked_add(1)?)?;
        }
    }
    let image_len = |degrees: &[u64]| {
        degrees.iter().zip(&strides).try_fold(1u64, |k, (&d, &s)| k.checked_add(d.checked_mul(s)?))
    };
    let la = image_len(da)?;
    let lb = image_len(db)?;
    let _dense = reserve_dense("squarefree Kronecker gcd", la.max(lb), 8 * 64).ok()?;
    let modulus = BigInt::from(p);
    let scale = if a.p == 0 {
        a.num.coeffs.big(0).gcd(&b.num.coeffs.big(0)).mod_floor(&modulus).to_u64()?
    } else {
        1
    };
    if scale == 0 {
        return None;
    }
    let monomial = |e: &[u64], at: &[u64]| {
        e.iter().zip(at).filter(|&(&k, &x)| k != 0 && x != 1)
            .fold(1, |acc, (&k, &x)| md.mul(acc, md.pow(x, k)))
    };
    let decode = |k: u64| -> Vec<u64> {
        bounds.iter().zip(&strides).map(|(&d, &s)| {
            if s == 0 { 0 } else { k / s % (d + 1) }
        }).collect()
    };
    for trial in 0..=attempts {
        let at = if trial == 0 { vec![1; n] } else {
            points(&mut rng, n, p - 1).into_iter().map(|x| x + 1).collect()
        };
        let image = |terms: &Terms, len: u64| {
            let mut v = vec![0; len as usize];
            for (e, a) in terms {
                let k = e.iter().zip(&strides).map(|(d, s)| d * s).sum::<u64>() as usize;
                v[k] = md.add(v[k], md.mul(*a, monomial(e, &at)));
            }
            up::trim(v)
        };
        let u = up::gcd(&image(&aa, la), &image(&bb, lb), &md);
        if u.is_empty() || u.len() as u64 > span {
            continue;
        }
        let inv: Vec<_> = at.iter().map(|&x| md.inv(x).unwrap()).collect();
        let lc = md.mul(scale, monomial(&decode(u.len() as u64 - 1), &at));
        let mut terms = Vec::new();
        for (k, &c) in u.iter().enumerate().filter(|&(_, &c)| c != 0) {
            let e = decode(k as u64);
            let c = md.mul(md.mul(c, lc), monomial(&e, &inv));
            let value = if a.p == 0 && c > p / 2 { BigInt::from(c) - &modulus } else { BigInt::from(c) };
            terms.push((e, value));
        }
        let mut num = ZPoly::from_terms(n, terms).ok()?;
        if num.degrees() != bounds {
            continue;
        }
        if a.p == 0 {
            num = num.divexact_scalar(&num.content());
        }
        let h = QPoly { num, p: a.p, den: BigInt::one() };
        if divexact_q(a, &h).ok()?.is_some() && divexact_q(b, &h).ok()?.is_some() {
            return Some(h);
        }
    }
    None
}

fn common(a: &QPoly, b: &QPoly) -> Result<QPoly, String> {
    if constant(a) || constant(b) {
        return Ok(if constant(a) { a.clone() } else { b.clone() });
    }
    // If one input has a scalar leading coefficient in a variable the other
    // omits, any common divisor is a scalar.
    let da = a.num.degrees();
    let db = b.num.degrees();
    let pure_monic = |z: &ZPoly, i, d| {
        let mut top = z.exps.iter().filter(|&&w| z.exp(w, i) == d);
        top.next().is_some_and(|&w| w == d << z.shift(i)) && top.next().is_none()
    };
    if (0..a.num.n).any(|i| (db[i] == 0 && pure_monic(&a.num, i, da[i]))
                         || (da[i] == 0 && pure_monic(&b.num, i, db[i]))) {
        return Ok(one(a.num.n, a.p));
    }
    // Large inputs can have very sparse exact quotients, e.g. one partial
    // of (x^p+y^p)*(y+z+1). Avoid making dense images in that case.
    if da.iter().zip(&db).all(|(x, y)| x >= y) && divexact_q(a, b)?.is_some() {
        return Ok(b.clone());
    }
    if da.iter().zip(&db).all(|(x, y)| x <= y) && divexact_q(b, a)?.is_some() {
        return Ok(a.clone());
    }
    if let Some(g) = kronecker(a, b, &da, &db) {
        return Ok(g);
    }
    if a.p == 0 {
        let g = gcd::gcd_z(&a.num, &b.num)?;
        return Ok(QPoly::from_z(g.divexact_scalar(&g.content())));
    }
    if a.p >= 1 << 20 {
        return Ok(QPoly::modp(gcd::gcd_p(&a.num, &b.num, a.p)?, a.p));
    }
    let pk = Packing { n: a.num.n, bits: a.num.bits.max(b.num.bits) };
    let a_words = gcd::reduce(&a.num.repack(pk.bits), a.p);
    let b_words = gcd::reduce(&b.num.repack(pk.bits), a.p);
    let words: Vec<_> = a_words.iter().chain(&b_words).map(|t| t.0).collect();
    let _dense = reserve_dense("squarefree gcd", crate::dense_slots(&pk, &words), 8 * 8)?;
    let md = Modulus::new(a.p);
    let r = rdense::Ring { md: &md };
    let g = r.gcd(&rdense::from_words(&pk, &a_words), &rdense::from_words(&pk, &b_words));
    let (exps, cs): (Vec<_>, Vec<_>) = rdense::to_words(&pk, &g).into_iter().unzip();
    let num = ZPoly { n: pk.n, bits: pk.bits, exps, coeffs: Coeffs::Small(cs.into_iter().map(|c| c as i64).collect()) };
    Ok(QPoly::modp(num, a.p))
}

/// A degree-preserving squarefree univariate image rules out repeated
/// factors involving that variable. Certify each variable independently.
fn certified(z: &ZPoly, p: u64) -> bool {
    let prime = if p == 0 { (1 << 62) - 57 } else { p };
    let md = Modulus::new(prime);
    let degrees = z.degrees();
    let slots = degrees.iter().copied().max().unwrap_or(0).saturating_add(1);
    let Ok(_dense) = reserve_dense("squarefree image", slots, 8 * 64) else { return false };
    let cs = modular_terms(z, prime);
    let mut rng = 0x2545F4914F6CDD1Du64;
    let attempts = if p == 0 { 1 } else { 8 };
    degrees.iter().enumerate().all(|(i, &d)| {
        d == 0 || (cs.iter().any(|(e, _)| e[i] % prime != 0) && (0..attempts).any(|_| {
            let at = points(&mut rng, z.n, prime);
            let u = projection(&cs, i, d, &at, &md);
            u[d as usize] != 0 && up::gcd(&u, &up::derivative(&u, &md), &md).len() == 1
        }))
    })
}

fn derivative_gcd(f: &QPoly) -> Result<Option<QPoly>, String> {
    if certified(&f.num, f.p) {
        return Ok(None);
    }
    let mut g = f.clone();
    let mut derivatives: Vec<_> = (0..f.num.n).map(|i| derivative(f, i))
        .filter(|d| !d.num.is_zero()).collect();
    derivatives.sort_by_key(|d| d.num.len());
    for d in derivatives {
        g = common(&g, &d)?;
        if constant(&g) {
            return Ok(None);
        }
    }
    Ok(Some(g))
}

pub(crate) fn is_squarefree(f: &QPoly) -> Result<bool, String> {
    if f.num.len() == 1 {
        return Ok((0..f.num.n).all(|i| f.num.exp(f.num.exps[0], i) <= 1));
    }
    Ok(derivative_gcd(f)?.is_none())
}

fn add_layer(parts: &mut BTreeMap<u64, QPoly>, m: u64, h: QPoly) -> Result<(), String> {
    let h = if let Some(other) = parts.remove(&m) { other.mul(&h)? } else { h };
    parts.insert(m, h);
    Ok(())
}

fn layers(mut f: QPoly) -> Result<BTreeMap<u64, QPoly>, String> {
    let n = f.num.n;
    let p = f.p;
    let mut parts = BTreeMap::new();
    let mins: Vec<_> = (0..n).map(|i| f.num.exps.iter().map(|&w| f.num.exp(w, i)).min().unwrap_or(0)).collect();
    let pk = Packing { n, bits: f.num.bits };
    for (i, &m) in mins.iter().enumerate().filter(|&(_, &m)| m != 0) {
        let num = ZPoly { n, bits: pk.bits, exps: vec![1 << pk.shift(i)], coeffs: Coeffs::Small(vec![1]) };
        add_layer(&mut parts, m, QPoly { num, den: BigInt::one(), p })?;
    }
    let shift = pk.pack(&mins);
    for w in &mut f.num.exps {
        *w -= shift;
    }
    let mut scale = 1;
    while !constant(&f) {
        sagebrush_interrupt::check();
        let Some(mut c) = derivative_gcd(&f)? else {
            add_layer(&mut parts, scale, f)?;
            break;
        };
        if c.num.exps != f.num.exps || c.num.coeffs != f.num.coeffs {
            let mut w = exact(&f, &c)?;
            let mut i = 1;
            while !constant(&w) {
                sagebrush_interrupt::check();
                if constant(&c) {
                    add_layer(&mut parts, i * scale, w)?;
                    break;
                }
                let y = common(&w, &c)?;
                if constant(&y) {
                    add_layer(&mut parts, i * scale, w)?;
                    break;
                }
                let z = exact(&w, &y)?;
                if !constant(&z) {
                    add_layer(&mut parts, i * scale, z)?;
                }
                w = y;
                c = exact(&c, &w)?;
                i += 1;
            }
        }
        if constant(&c) {
            break;
        }
        // Factors with multiplicities divisible by p were never in w.
        // The residual is a p-th power; coefficients are fixed by Frobenius.
        let pk = Packing { n, bits: c.num.bits };
        if p == 0 || c.num.exps.iter().any(|&w| (0..n).any(|i| pk.exp(w, i) % p != 0)) {
            return Err("squarefree decomposition: residual is not a Frobenius power".into());
        }
        for w in &mut c.num.exps {
            *w = pk.pack(&pk.unpack(*w).into_iter().map(|e| e / p).collect::<Vec<_>>());
        }
        f = c;
        scale *= p;
    }
    Ok(parts)
}

fn reverse_lead(z: &ZPoly) -> BigInt {
    let pk = Packing { n: z.n, bits: z.bits };
    let (i, _) = z.exps.iter().enumerate().max_by_key(|&(_, &w)| pk.key(Order::InvLex, w)).unwrap();
    z.coeffs.big(i)
}

pub(crate) fn decomposition(f: QPoly) -> Result<Vec<Vec<u8>>, String> {
    if f.num.is_zero() {
        return Ok(vec![f.to_bytes()]);
    }
    let p = f.p;
    let n = f.num.n;
    let lead = reverse_lead(&f.num);
    let num = if p != 0 { lead } else if lead.is_negative() { -f.num.content() } else { f.num.content() };
    let den = f.den.clone();
    let mut out = vec![vec![]];
    for (m, h) in layers(f)? {
        let lead = reverse_lead(&h.num);
        let factor = if p == 0 {
            let content = h.num.content();
            let c = if lead.is_negative() { -content } else { content };
            QPoly::from_z(h.num.divexact_scalar(&c))
        } else {
            let md = Modulus::new(p);
            let inv = md.inv(lead.to_u64().unwrap()).unwrap();
            QPoly::modp(h.num.scale(&BigInt::from(inv)), p)
        };
        out.push(factor.to_bytes());
        out.push(m.to_string().into_bytes());
    }
    let unit = QPoly { num: ZPoly::from_terms(n, vec![(vec![0; n], num)])?, den, p };
    out[0] = unit.normalized().to_bytes();
    Ok(out)
}
