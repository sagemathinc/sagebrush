//! Places of k(t): valuation, uniformizer, residue, lift (F1 to F4), and all places of a degree (F10).

use crate::{Element, Fq, Poly, Polys, RationalField};
use num_traits::{One, Zero};
use sagebrush_bigint::BigUint;
use std::cmp::Ordering;

/// Why a polynomial gives no place.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum PlaceError {
    Constant,
    Reducible,
}

impl std::fmt::Display for PlaceError {
    fn fmt(&self, o: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        o.write_str(match self {
            PlaceError::Constant => "a constant polynomial gives no place",
            PlaceError::Reducible => "the polynomial isn't irreducible, so it gives no place",
        })
    }
}

/// A place of k(t).
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Place {
    /// by its monic irreducible polynomial
    Finite(Poly),
    /// the pole of t
    Infinite,
}

impl Place {
    /// The place of an irreducible polynomial, which need not be monic.
    pub fn finite(r: &Polys, pi: &[Fq]) -> Result<Place, PlaceError> {
        let pi = r.trim(pi.to_vec());
        if pi.len() < 2 {
            return Err(PlaceError::Constant);
        }
        if !r.is_irreducible(&pi) {
            return Err(PlaceError::Reducible);
        }
        Ok(Place::Finite(r.monic(&pi)))
    }

    /// The place of a polynomial known to be monic and irreducible.
    pub(crate) fn known(_: &Polys, pi: Poly) -> Place {
        Place::Finite(pi)
    }

    /// [residue field : k].
    pub fn degree(&self) -> usize {
        match self {
            Place::Finite(pi) => pi.len() - 1,
            Place::Infinite => 1,
        }
    }

    /// The finite places by degree and then by coefficients from the top, the infinite one last.
    pub fn order(&self, o: &Place) -> Ordering {
        match (self, o) {
            (Place::Finite(a), Place::Finite(b)) => a.len().cmp(&b.len()).then_with(|| a.iter().rev().cmp(b.iter().rev())),
            (Place::Finite(_), _) => Ordering::Less,
            (_, Place::Finite(_)) => Ordering::Greater,
            _ => Ordering::Equal,
        }
    }

    /// pi, or 1/t.
    pub fn uniformizer(&self, k: &RationalField) -> Element {
        match self {
            Place::Finite(pi) => k.polynomial(pi),
            Place::Infinite => k.element(&[1], &[0, 1]).expect("t isn't 0"),
        }
    }

    /// The exponent of the place in a polynomial, with what is left; None for 0.  Finite places only.
    fn exponent(r: &Polys, pi: &[Fq], a: &[Fq]) -> Option<(usize, Poly)> {
        if a.is_empty() {
            return None;
        }
        // most often it doesn't divide
        if pi.len() == 2 && r.eval(a, r.field().neg(pi[0])) != 0 {
            return Some((0, a.to_vec()));
        }
        Some(r.remove(a, pi))
    }

    /// v(x), None for x = 0.
    pub fn valuation(&self, k: &RationalField, x: &Element) -> Option<i64> {
        if x.is_zero() {
            return None;
        }
        Some(match self {
            Place::Infinite => x.den.len() as i64 - x.num.len() as i64,
            Place::Finite(pi) => {
                // x is in lowest terms: pi divides at most one of the two
                match Place::exponent(k.ring(), pi, &x.num)?.0 {
                    0 => -(Place::exponent(k.ring(), pi, &x.den)?.0 as i64),
                    e => e as i64,
                }
            }
        })
    }

    /// The residue of x / w^n, w the uniformizer, as a polynomial of degree < deg P in t mod pi (a constant at the
    /// infinite place); None if v(x) < n.
    pub fn residue(&self, k: &RationalField, x: &Element, n: i64) -> Option<Poly> {
        let r = k.ring();
        let Some(v) = self.valuation(k, x) else { return Some(vec![]) };
        if v != n {
            return (v > n).then(Vec::new);
        }
        Some(match self {
            // den is monic, and the degrees of num and t^n den are equal
            Place::Infinite => vec![*x.num.last()?],
            Place::Finite(pi) => {
                let (_, num) = Place::exponent(r, pi, &x.num)?;
                let (_, den) = Place::exponent(r, pi, &x.den)?;
                let i = r.inv_mod(&den, pi).expect("prime to the place");
                r.rem(&r.mul(&r.rem(&num, pi), &i), pi)
            }
        })
    }

    /// An element of valuation >= n whose residue at level n is c, a polynomial that is read modulo pi (a constant at
    /// the infinite place, None otherwise).
    pub fn lift(&self, k: &RationalField, c: &[Fq], n: i64) -> Option<Element> {
        let r = k.ring();
        let c = r.trim(c.to_vec());
        let (c, w) = match self {
            Place::Infinite if c.len() > 1 => return None,
            Place::Infinite => (c, vec![0, 1]),
            Place::Finite(pi) => (r.rem(&c, pi), pi.clone()),
        };
        // w^|n|, w = t at the infinite place, whose uniformizer is 1/t
        let up = matches!(self, Place::Finite(_)) == (n >= 0);
        let (mut power, mut b, mut e) = (vec![1], w, n.unsigned_abs());
        while e > 0 {
            sagebrush_interrupt::check_coarse();
            if e & 1 == 1 {
                power = r.mul(&power, &b);
            }
            e >>= 1;
            if e > 0 {
                b = r.mul(&b, &b);
            }
        }
        if up {
            Some(k.polynomial(&r.mul(&c, &power)))
        } else {
            k.element(&c, &power)
        }
    }
}

/// The number of places of degree d >= 1, the infinite one among those of degree 1 (F10).
pub fn count_places(q: u64, d: u32) -> BigUint {
    let (mut plus, mut minus) = (BigUint::zero(), BigUint::zero());
    for e in (1..=d).filter(|e| d.is_multiple_of(*e)) {
        // mu(d/e)
        let (mut n, mut mu, mut l) = (d / e, 1, 2);
        while n > 1 {
            if n % l == 0 {
                n /= l;
                mu = if n % l == 0 { 0 } else { -mu };
                if mu == 0 {
                    break;
                }
            } else {
                l += 1;
            }
        }
        let term = BigUint::from(q).pow(e);
        match mu {
            1 => plus += term,
            -1 => minus += term,
            _ => {}
        }
    }
    let n = (plus - minus) / BigUint::from(d);
    if d == 1 { n + BigUint::one() } else { n }
}

/// The finite places of degree d >= 1 in order, from a monic polynomial on, given by its lower coefficients (`start`,
/// None for the first one).  At most `most` polynomials, but at least one, are looked at; with them comes the `start`
/// to go on with, None at the end.
pub fn places(k: &RationalField, d: usize, start: Option<Poly>, most: usize) -> (Vec<Place>, Option<Poly>) {
    let q = k.constants().q();
    let mut low = start.unwrap_or_else(|| vec![0; d]);
    let mut todo = vec![];
    let mut next = None;
    loop {
        if todo.len() == most.max(1) {
            next = Some(low);
            break;
        }
        let mut a = low.clone();
        a.push(1);
        todo.push(a);
        // the next one, the constant term first
        let Some(i) = low.iter().position(|&c| c != q - 1) else { break };
        low[..i].fill(0);
        low[i] += 1;
    }
    let good = crate::many(&todo, 256, None, |a| {
        sagebrush_interrupt::check();
        // (a root is seen sooner than by the test)
        (d == 1 || a[0] != 0) && k.ring().is_irreducible(a)
    });
    (todo.into_iter().zip(good).filter(|(_, g)| *g).map(|(a, _)| Place::Finite(a)).collect(), next)
}
