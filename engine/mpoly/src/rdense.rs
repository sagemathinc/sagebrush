//! Recursive dense polynomials over GF(p) (any prime p): a polynomial in
//! the variables k..n-1 is a vector of coefficients in variable k (constant
//! first), each a polynomial in k+1..n-1, down to field elements.  The
//! setting of the primitive-PRS gcd, which needs no evaluation points (so
//! it works over the smallest fields, where Brown's algorithm runs out of
//! them), and of the exact divisions of multivariate factorization over
//! GF(p).

use crate::order::Packing;
use sagebrush_bigint::nmod::Modulus;

/// A polynomial at some level: C at level 0 (no variables left), P above.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum D {
    C(u64),
    P(Vec<D>),
}

pub struct Ring<'a> {
    pub md: &'a Modulus,
}

fn zero(level: usize) -> D {
    if level == 0 {
        D::C(0)
    } else {
        D::P(vec![])
    }
}

fn one(level: usize) -> D {
    if level == 0 {
        D::C(1)
    } else {
        D::P(vec![one(level - 1)])
    }
}

pub fn is_zero(a: &D) -> bool {
    match a {
        D::C(c) => *c == 0,
        D::P(v) => v.is_empty(),
    }
}

fn coeffs(a: &D) -> &[D] {
    match a {
        D::P(v) => v,
        D::C(_) => unreachable!("a constant at a positive level"),
    }
}

fn trim(mut v: Vec<D>) -> D {
    while v.last().is_some_and(is_zero) {
        v.pop();
    }
    D::P(v)
}

/// The degree in the outer variable (-1 for 0).
pub fn deg(a: &D) -> isize {
    coeffs(a).len() as isize - 1
}

impl Ring<'_> {
    pub fn add(&self, a: &D, b: &D) -> D {
        let mut r = a.clone();
        self.add_scaled(&mut r, b, 1);
        r
    }

    fn zero_like(&self, a: &D) -> D {
        match a {
            D::C(_) => D::C(0),
            D::P(_) => D::P(vec![]),
        }
    }

    pub fn neg(&self, a: &D) -> D {
        match a {
            D::C(x) => D::C(self.md.neg(*x)),
            D::P(v) => D::P(v.iter().map(|t| self.neg(t)).collect()),
        }
    }

    pub fn sub(&self, a: &D, b: &D) -> D {
        let mut r = a.clone();
        self.add_scaled(&mut r, b, self.md.neg(1));
        r
    }

    pub fn scale(&self, a: &D, c: u64) -> D {
        match a {
            D::C(x) => D::C(self.md.mul(*x, c)),
            D::P(v) => trim(v.iter().map(|t| self.scale(t, c)).collect()),
        }
    }

    pub fn mul(&self, a: &D, b: &D) -> D {
        match (a, b) {
            (D::C(x), D::C(y)) => D::C(self.md.mul(*x, *y)),
            (D::P(x), D::P(y)) => {
                if x.is_empty() || y.is_empty() {
                    return D::P(vec![]);
                }
                let z = self.zero_like(x.last().unwrap());
                let mut out = vec![z; x.len() + y.len() - 1];
                for (i, p) in x.iter().enumerate() {
                    if is_zero(p) {
                        continue;
                    }
                    for (j, q) in y.iter().enumerate() {
                        if is_zero(q) {
                            continue;
                        }
                        self.addmul(&mut out[i + j], p, q);
                    }
                }
                trim(out)
            }
            _ => unreachable!("levels differ"),
        }
    }

    /// acc += p * q, in place.
    fn addmul(&self, acc: &mut D, p: &D, q: &D) {
        match (acc, p, q) {
            (D::C(a), D::C(x), D::C(y)) => *a = self.md.add(*a, self.md.mul(*x, *y)),
            (D::P(a), D::P(x), D::P(y)) => {
                if x.is_empty() || y.is_empty() {
                    return;
                }
                let need = x.len() + y.len() - 1;
                if a.len() < need {
                    let z = self.zero_like(x.last().unwrap());
                    a.resize(need, z);
                }
                for (i, u) in x.iter().enumerate() {
                    if is_zero(u) {
                        continue;
                    }
                    for (j, w) in y.iter().enumerate() {
                        if is_zero(w) {
                            continue;
                        }
                        self.addmul(&mut a[i + j], u, w);
                    }
                }
                while a.last().is_some_and(is_zero) {
                    a.pop();
                }
            }
            _ => unreachable!("levels differ"),
        }
    }

    /// acc += c * b (c a field element), in place.
    fn add_scaled(&self, acc: &mut D, b: &D, c: u64) {
        match (acc, b) {
            (D::C(a), D::C(x)) => *a = self.md.add(*a, self.md.mul(*x, c)),
            (D::P(a), D::P(y)) => {
                if a.len() < y.len() {
                    if let Some(l) = y.last() {
                        let z = self.zero_like(l);
                        a.resize(y.len(), z);
                    }
                }
                for (i, w) in y.iter().enumerate() {
                    if !is_zero(w) {
                        self.add_scaled(&mut a[i], w, c);
                    }
                }
                while a.last().is_some_and(is_zero) {
                    a.pop();
                }
            }
            _ => unreachable!("levels differ"),
        }
    }

    /// a * x^k (x the outer variable).
    fn shift(&self, a: &D, k: usize) -> D {
        let v = coeffs(a);
        if v.is_empty() {
            return a.clone();
        }
        let z = self.zero_like(&v[0]);
        let mut out = vec![z; k];
        out.extend(v.iter().cloned());
        D::P(out)
    }

    /// a / b when b divides a exactly, else None.
    pub fn divexact(&self, a: &D, b: &D) -> Option<D> {
        match (a, b) {
            (D::C(x), D::C(y)) => {
                if *y == 0 {
                    return None;
                }
                Some(D::C(self.md.mul(*x, self.md.inv(*y)?)))
            }
            (D::P(_), D::P(y)) => {
                if y.is_empty() {
                    return None;
                }
                let db = y.len() - 1;
                let lb = &y[db];
                let mut r = a.clone();
                let z = self.zero_like(lb);
                let mut q: Vec<D> = vec![];
                while !is_zero(&r) {
                    let rv = coeffs(&r);
                    if rv.len() < y.len() {
                        return None;
                    }
                    let k = rv.len() - 1 - db;
                    let c = self.divexact(&rv[rv.len() - 1], lb)?;
                    if q.len() <= k {
                        q.resize(k + 1, z.clone());
                    }
                    q[k] = c.clone();
                    let t = self.shift(&self.mul(&D::P(vec![c]), b), k);
                    r = self.sub(&r, &t);
                }
                Some(trim(q))
            }
            _ => unreachable!("levels differ"),
        }
    }

    /// The pseudo-remainder of a by b (outer variable): lc(b)^(da-db+1) a
    /// mod b exactly (the subresultant sequence depends on the power).
    fn prem(&self, a: &D, b: &D, guarded: Guard<'_>) -> Result<D, String> {
        let y = coeffs(b);
        let db = y.len() - 1;
        let lb = D::P(vec![y[db].clone()]);
        let mut r = a.clone();
        let mut steps = 0isize;
        let want = deg(a) - db as isize + 1;
        while !is_zero(&r) && deg(&r) >= db as isize {
            let rv = coeffs(&r);
            let k = rv.len() - 1 - db;
            let lr = D::P(vec![rv[rv.len() - 1].clone()]);
            // r = lb * r - lr * x^k * b
            let left = self.mul_for_gcd(&lb, &r, guarded)?;
            let right = self.mul_for_gcd(&lr, b, guarded)?;
            r = self.sub(&left, &self.shift(&right, k));
            steps += 1;
        }
        for _ in steps..want.max(0) {
            r = self.mul_for_gcd(&lb, &r, guarded)?;
        }
        Ok(r)
    }

    fn pow(&self, a: &D, e: usize, guarded: Guard<'_>) -> Result<D, String> {
        let mut r = one_like(a);
        for _ in 0..e {
            r = self.mul_for_gcd(&r, a, guarded)?;
        }
        Ok(r)
    }

    /// The gcd of the coefficients (outer variable), at the level below.
    pub fn content(&self, a: &D) -> D {
        self.content_impl(a, None).expect("unguarded content")
    }

    fn content_impl(&self, a: &D, guarded: Guard<'_>) -> Result<D, String> {
        let v = coeffs(a);
        let mut g: Option<D> = None;
        for c in v {
            if is_zero(c) {
                continue;
            }
            g = Some(match g {
                None => self.normal(c),
                Some(h) => self.gcd_impl(&h, c, guarded)?,
            });
            if g.as_ref().is_some_and(|h| self.is_unit(h)) {
                break;
            }
        }
        Ok(g.unwrap_or_else(|| match v.first() {
            Some(t) => self.zero_like(t),
            None => D::C(0),
        }))
    }

    fn is_unit(&self, a: &D) -> bool {
        match a {
            D::C(c) => *c != 0,
            D::P(v) => v.len() == 1 && self.is_unit(&v[0]),
        }
    }

    /// The leading field coefficient (innermost).
    pub fn lead_const(&self, a: &D) -> u64 {
        match a {
            D::C(c) => *c,
            D::P(v) => v.last().map_or(0, |t| self.lead_const(t)),
        }
    }

    /// a with leading field coefficient 1.
    pub fn normal(&self, a: &D) -> D {
        let l = self.lead_const(a);
        if l == 0 || l == 1 {
            return a.clone();
        }
        self.scale(a, self.md.inv(l).unwrap())
    }

    /// The primitive part (outer variable), normalized.
    fn pp(&self, a: &D, c: D) -> D {
        self.normal(&self.divexact(a, &D::P(vec![c])).expect("content divides"))
    }

    /// gcd(a, b), normalized (leading field coefficient 1).
    pub fn gcd(&self, a: &D, b: &D) -> D {
        self.gcd_impl(a, b, None).expect("unguarded gcd")
    }

    fn gcd_impl(&self, a: &D, b: &D, guarded: Guard<'_>) -> Result<D, String> {
        if is_zero(a) {
            return Ok(self.normal(b));
        }
        if is_zero(b) {
            return Ok(self.normal(a));
        }
        match (a, b) {
            (D::C(_), D::C(_)) => Ok(D::C(1)),
            (D::P(_), D::P(_)) => {
                sagebrush_interrupt::check();
                let (ca, cb) = (self.content_impl(a, guarded)?, self.content_impl(b, guarded)?);
                let c = self.gcd_impl(&ca, &cb, guarded)?;
                let (mut x, mut y) = (self.pp(a, ca), self.pp(b, cb));
                if deg(&x) < deg(&y) {
                    std::mem::swap(&mut x, &mut y);
                }
                // the subresultant sequence: the remainders divided by
                // known factors, so their coefficients stay small
                let lvl1 = one_like(coeffs(&x).last().unwrap());
                let (mut g, mut h) = (lvl1.clone(), lvl1);
                let gcd = loop {
                    if deg(&y) == 0 {
                        break one_like(&x);
                    }
                    let delta = (deg(&x) - deg(&y)) as usize;
                    let r = self.prem(&x, &y, guarded)?;
                    if is_zero(&r) {
                        break self.pp(&y, self.content_impl(&y, guarded)?);
                    }
                    let power = self.pow(&h, delta, guarded)?;
                    let den = self.mul_for_gcd(&g, &power, guarded)?;
                    let r = self.divexact(&r, &D::P(vec![den])).expect("subresultant division");
                    x = y;
                    y = r;
                    g = coeffs(&x).last().unwrap().clone();
                    h = if delta == 0 {
                        h
                    } else {
                        self.divexact(&self.pow(&g, delta, guarded)?, &self.pow(&h, delta - 1, guarded)?).expect("subresultant h")
                    };
                };
                Ok(self.normal(&self.mul_for_gcd(&gcd, &D::P(vec![c]), guarded)?))
            }
            _ => unreachable!("levels differ"),
        }
    }

    fn mul_for_gcd(&self, a: &D, b: &D, guarded: Guard<'_>) -> Result<D, String> {
        let Some(hold) = guarded else { return Ok(self.mul(a, b)) };
        if matches!(a, D::C(_)) || is_zero(a) || is_zero(b) {
            return Ok(self.mul(a, b));
        }
        // Reserve for the coefficient vectors of the product and its
        // shifted, scaled and subtraction temporaries in the PRS.
        fn degrees(f: &D, k: usize, out: &mut Vec<u64>) {
            if let D::P(cs) = f {
                if cs.is_empty() {
                    return;
                }
                if k == out.len() {
                    out.push(0);
                }
                out[k] = out[k].max((cs.len() - 1) as u64);
                for c in cs {
                    degrees(c, k + 1, out);
                }
            }
        }
        let (mut da, mut db) = (vec![], vec![]);
        degrees(a, 0, &mut da);
        degrees(b, 0, &mut db);
        let mut width = 1u64;
        let mut slots = 0u64;
        for (&da, db) in da.iter().zip(db) {
            width = width.saturating_mul(da.saturating_add(db).saturating_add(1));
            slots = slots.saturating_add(width);
        }
        // (held, not released with the product: the remainders, powers and
        // denominators made from it stay live for the rest of the sequence)
        let need = slots.saturating_mul(8 * std::mem::size_of::<D>() as u64);
        let mut held = hold.borrow_mut();
        if held.amount() < need {
            let extra = need - held.amount();
            held.grow("polynomial gcd", extra).map_err(|e| e.to_string())?;
        }
        drop(held);
        sagebrush_interrupt::check();
        Ok(self.mul(a, b))
    }
}

/// The guarded route's memory: one reservation, held until the gcd
/// returns, grown to the largest product's estimate (each product's
/// estimate counts it and the temporaries made from it), so the ledger
/// covers the sequence's live intermediates, not only each product while it
/// is made (#3468).  None: unguarded.
type Guard<'a> = Option<&'a std::cell::RefCell<sagebrush_ledger::Reservation>>;

fn one_like(a: &D) -> D {
    fn level(a: &D) -> usize {
        match a {
            D::C(_) => 0,
            // the last coefficient is nonzero (trimmed): a zero one would
            // not tell its level
            D::P(v) => 1 + v.last().map_or(0, level),
        }
    }
    one(level(a))
}

// ------------------------------------------------- conversions with words

/// The polynomial (words in pk, coefficients mod p) as a dense recursive
/// polynomial in all n variables.
pub fn from_words(pk: &Packing, f: &[(u64, u64)]) -> D {
    fn build(pk: &Packing, terms: &[(Vec<u64>, u64)], k: usize) -> D {
        if k == pk.n {
            return D::C(terms.iter().map(|t| t.1).fold(0, |a, b| a.wrapping_add(b)));
        }
        let d = terms.iter().map(|t| t.0[k]).max();
        let Some(d) = d else { return zero(pk.n - k) };
        let mut out = vec![];
        for e in 0..=d {
            let sub: Vec<(Vec<u64>, u64)> = terms.iter().filter(|t| t.0[k] == e).cloned().collect();
            out.push(if sub.is_empty() { zero(pk.n - k - 1) } else { build(pk, &sub, k + 1) });
        }
        trim(out)
    }
    let terms: Vec<(Vec<u64>, u64)> = f.iter().filter(|x| x.1 != 0).map(|&(w, c)| (pk.unpack(w), c)).collect();
    if pk.n == 0 {
        return D::C(terms.first().map_or(0, |t| t.1));
    }
    build(pk, &terms, 0)
}

/// Back to (word, coefficient) pairs, decreasing words.
pub fn to_words(pk: &Packing, a: &D) -> Vec<(u64, u64)> {
    fn walk(pk: &Packing, a: &D, k: usize, e: &mut Vec<u64>, out: &mut Vec<(u64, u64)>) {
        match a {
            D::C(c) => {
                if *c != 0 {
                    out.push((pk.pack(e), *c));
                }
            }
            D::P(v) => {
                for (i, t) in v.iter().enumerate() {
                    e[k] = i as u64;
                    walk(pk, t, k + 1, e, out);
                }
                e[k] = 0;
            }
        }
    }
    let mut out = vec![];
    let mut e = vec![0u64; pk.n];
    walk(pk, a, 0, &mut e, &mut out);
    out.sort_unstable_by(|x, y| y.0.cmp(&x.0));
    out
}

/// The prime-field gcd for inputs the evaluation lane cannot handle.
pub(crate) fn gcd_p(a: &crate::ZPoly, b: &crate::ZPoly, p: u64) -> Result<crate::ZPoly, String> {
    use crate::{Coeffs, ZPoly};

    let pk = Packing { n: a.n, bits: a.bits.max(b.bits) };
    let md = Modulus::new(p);
    let r = Ring { md: &md };
    let (a, b) = (a.repack(pk.bits), b.repack(pk.bits));
    let words: Vec<_> = a.exps.iter().chain(&b.exps).copied().collect();
    let _dense = crate::reserve_dense("polynomial gcd", crate::dense_slots(&pk, &words), 8 * 8)?;
    let a = from_words(&pk, &crate::gcd::reduce(&a, p));
    let b = from_words(&pk, &crate::gcd::reduce(&b, p));
    let hold = std::cell::RefCell::new(sagebrush_ledger::reserve("polynomial gcd", 0).map_err(|e| e.to_string())?);
    let (exps, coeffs) = to_words(&pk, &r.gcd_impl(&a, &b, Some(&hold))?).into_iter()
        .map(|(e, c)| (e, c as i64)).unzip();
    Ok(ZPoly { n: pk.n, bits: pk.bits, exps, coeffs: Coeffs::Small(coeffs) })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::alloc::{GlobalAlloc, Layout, System};
    use std::cell::Cell;

    // A counting allocator (this thread's live bytes and their peak) for
    // the guarded gcd's test below.
    struct Counting;

    thread_local! {
        static LIVE: Cell<isize> = const { Cell::new(0) };
        static PEAK: Cell<isize> = const { Cell::new(0) };
    }

    fn count(grow: isize, transient: isize) {
        let _ = LIVE.try_with(|live| {
            let now = live.get();
            if grow > 0 || transient > 0 {
                let _ = PEAK.try_with(|peak| peak.set(peak.get().max(now + grow.max(0) + transient)));
            }
            live.set(now + grow);
        });
    }

    // SAFETY: every method forwards to `System` with the caller's own
    // arguments; the counting only updates this thread's cells, which never
    // allocate.
    #[allow(unsafe_code)]
    unsafe impl GlobalAlloc for Counting {
        unsafe fn alloc(&self, l: Layout) -> *mut u8 {
            let p = System.alloc(l);
            if !p.is_null() {
                count(l.size() as isize, 0);
            }
            p
        }
        unsafe fn dealloc(&self, p: *mut u8, l: Layout) {
            System.dealloc(p, l);
            count(-(l.size() as isize), 0);
        }
        unsafe fn realloc(&self, p: *mut u8, l: Layout, new: usize) -> *mut u8 {
            let q = System.realloc(p, l, new);
            if !q.is_null() {
                let (old, new) = (l.size() as isize, new as isize);
                count(new - old, old.min(new));
            }
            q
        }
    }

    #[global_allocator]
    static ALLOC: Counting = Counting;

    #[test]
    fn guarded_gcd_holds_its_intermediates_in_the_ledger() {
        // #3468: each product's reservation was released as soon as the
        // product was made, so the ledger held nothing for the remainders
        // that stay live.  Now one reservation is held for the whole gcd and
        // covers the live heap's peak.
        let md = Modulus::new(101);
        let r = Ring { md: &md };
        let pk = Packing { n: 3, bits: 8 };
        let poly = |seed: u64, d: u64| {
            let mut t = vec![];
            let mut s = seed;
            for i in 0..=d {
                for j in 0..=d - i {
                    for k in 0..=d - i - j {
                        s = s.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
                        t.push((pk.pack(&[i, j, k]), (s >> 33) % 101));
                    }
                }
            }
            from_words(&pk, &t)
        };
        let (l, u, v) = (poly(1, 3), poly(2, 3), poly(3, 3));
        let (a, b) = (r.mul(&l, &u), r.mul(&l, &v));
        let want = r.gcd(&a, &b);
        assert_eq!(want, r.normal(&l));
        let hold = std::cell::RefCell::new(sagebrush_ledger::reserve("polynomial gcd", 0).unwrap());
        let base = LIVE.with(Cell::get);
        PEAK.with(|p| p.set(base));
        let g = r.gcd_impl(&a, &b, Some(&hold)).unwrap();
        let peak = (PEAK.with(Cell::get) - base) as u64;
        assert_eq!(g, want);
        let held = hold.borrow().amount();
        assert!(peak > 0 && held >= peak, "the ledger holds {held} bytes, the live heap peaked {peak} bytes above the inputs");
    }

    #[test]
    fn gcd_small_field() {
        // over GF(2): gcd((x + y + 1)^2 (x y + 1), (x + y + 1) (x + y^2)) = x + y + 1
        let md = Modulus::new(2);
        let r = Ring { md: &md };
        let pk = Packing { n: 2, bits: 8 };
        let w = |a: u64, b: u64| pk.pack(&[a, b]);
        let l = from_words(&pk, &[(w(1, 0), 1), (w(0, 1), 1), (w(0, 0), 1)]);
        let u = from_words(&pk, &[(w(1, 1), 1), (w(0, 0), 1)]);
        let v = from_words(&pk, &[(w(1, 0), 1), (w(0, 2), 1)]);
        let a = r.mul(&r.mul(&l, &l), &u);
        let b = r.mul(&l, &v);
        let g = r.gcd(&a, &b);
        assert_eq!(g, l);
        assert_eq!(r.divexact(&a, &g).unwrap(), r.mul(&l, &u));
        assert_eq!(to_words(&pk, &from_words(&pk, &[(w(1, 0), 1), (w(0, 1), 1)])), vec![(w(1, 0), 1), (w(0, 1), 1)]);
    }
}
