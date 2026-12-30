//! Short vectors, closest vectors and theta series of a positive definite integer form Q(x) = x^T G x, every decision
//! made in integers: no vector is missed and none is extra (SPEC.md has the proofs).

mod exact;
mod num;
mod search;

use num::Num;
use num_traits::{One, Signed, Zero};
pub use sagebrush_bigint::BigInt;
use search::{search, Task, Triangle};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Error {
    /// the arrays don't have the sizes that n says
    Sizes,
    NotSymmetric,
    NotDefinite,
    /// the change of basis isn't unimodular
    NotUnimodular,
    /// the caller's `stop` said so
    Stopped,
    /// the caller's `room` refused the results' memory
    Memory,
}

enum Fail {
    Overflow,
    Stopped,
    Memory,
}

/// Vectors, n numbers each, and their values: sorted by value, then by entries.
#[derive(Debug, Clone, PartialEq)]
pub enum Found {
    /// all of them integers that a double holds exactly
    Doubles { vectors: Vec<f64>, values: Vec<f64> },
    Big { vectors: Vec<BigInt>, values: Vec<BigInt> },
}

impl Found {
    pub fn len(&self) -> usize {
        match self {
            Found::Doubles { values, .. } => values.len(),
            Found::Big { values, .. } => values.len(),
        }
    }
    pub fn is_empty(&self) -> bool {
        self.len() == 0
    }
}

/// What a caller gives a running search: whether to stop, and whether the results may take so many bytes.
pub struct Host<'a> {
    pub stop: &'a mut dyn FnMut() -> bool,
    pub room: &'a mut dyn FnMut(usize) -> bool,
}

/// A form in the basis that is searched: G' = U^T G U, x = U y.
pub struct Form {
    n: usize,
    gram: Vec<BigInt>,
    change: Vec<BigInt>,
    back: Vec<BigInt>,
}

/// Which vectors a search keeps.
enum Keep {
    All,
    /// those of the least value but 0 that is found; the bound follows them
    Least { zero_too: bool },
    First,
}

/// The vectors kept, in doubles or in big integers.
struct Kept<T> {
    vectors: Vec<T>,
    values: Vec<T>,
}

impl Form {
    /// `change` is a unimodular matrix whose columns are a better basis (an LLL-reduced one), or None: it decides how long
    /// a search takes, never what it finds.
    pub fn new(n: usize, gram: &[BigInt], change: Option<&[BigInt]>) -> Result<Form, Error> {
        if gram.len() != n * n || change.is_some_and(|u| u.len() != n * n) {
            return Err(Error::Sizes);
        }
        if (0..n).any(|i| (0..i).any(|j| gram[i * n + j] != gram[j * n + i])) {
            return Err(Error::NotSymmetric);
        }
        let unit: Vec<BigInt> = (0..n * n).map(|k| if k % (n + 1) == 0 { BigInt::one() } else { BigInt::zero() }).collect();
        let (change, back) = match change {
            None => (unit.clone(), unit),
            Some(u) => (u.to_vec(), exact::inverse(u, n).ok_or(Error::NotUnimodular)?),
        };
        let gram = exact::times(&exact::transposed(&change, n), &exact::times(gram, &change, n), n);
        match Triangle::<BigInt>::of(n, &gram) {
            Some(Some(_)) => Ok(Form { n, gram, change, back }),
            _ => Err(Error::NotDefinite),
        }
    }

    pub fn n(&self) -> usize {
        self.n
    }

    /// First in 128 bits, then, if a number doesn't fit, all of it again in big integers.
    fn both<R>(&self, host: &mut Host, small: impl Fn(&Form, &mut Host) -> Result<R, Fail>, big: impl Fn(&Form, &mut Host) -> Result<R, Fail>) -> Result<R, Error> {
        let got = match small(self, host) {
            Err(Fail::Overflow) => big(self, host),
            other => other,
        };
        got.map_err(|e| match e {
            Fail::Stopped => Error::Stopped,
            Fail::Memory | Fail::Overflow => Error::Memory, // (big integers don't overflow)
        })
    }

    fn triangle<T: Num>(&self) -> Result<Triangle<T>, Fail> {
        let g: Option<Vec<T>> = self.gram.iter().map(T::of).collect();
        // (positive definite: `new` has seen to it)
        Triangle::of(self.n, &g.ok_or(Fail::Overflow)?).ok_or(Fail::Overflow)?.ok_or(Fail::Overflow)
    }

    fn collect<T: Num>(&self, low: &BigInt, high: Option<&BigInt>, m: &BigInt, r: &[BigInt], keep: &Keep, doubles: bool, host: &mut Host) -> Result<Found, Fail> {
        let n = self.n;
        let f = self.triangle::<T>()?;
        let of = |x: &BigInt| T::of(x).ok_or(Fail::Overflow);
        let (tm, tr) = (of(m)?, r.iter().map(T::of).collect::<Option<Vec<T>>>().ok_or(Fail::Overflow)?);
        let half = m.is_one() && r.iter().all(Zero::is_zero); // (closest to 0: 0 alone)
        let high = match high {
            Some(h) => of(h)?,
            None => f.rounded(&tm, &tr).ok_or(Fail::Overflow)?,
        };
        let change: Vec<T> = self.change.iter().map(T::of).collect::<Option<_>>().ok_or(Fail::Overflow)?;
        let mut kept: Kept<T> = Kept { vectors: Vec::new(), values: Vec::new() };
        let mut flat: Kept<f64> = Kept { vectors: Vec::new(), values: Vec::new() };
        let mut asked = 0usize;
        let Host { stop, room } = host;
        let mut leaf = |y: &[T], q: &T, high: &mut T| -> Result<bool, Fail> {
            if let Keep::Least { zero_too } = keep {
                if q.sign() == 0 && !zero_too {
                    return Ok(true);
                }
                if q < high {
                    *high = q.clone();
                    kept.vectors.clear();
                    kept.values.clear();
                    flat.vectors.clear();
                    flat.values.clear();
                }
            } else if half && q.sign() == 0 && !matches!(keep, Keep::First) {
                return Ok(true);
            }
            // (x = U (y + r') / m, where y + r' is a multiple of m)
            let count = (kept.values.len() + flat.values.len() + 1) * (n + 1);
            if count > asked {
                asked = (count * 2).max(4096);
                // (a list that doubles holds its old and its new half for a moment; then the sorted copy)
                if !room(asked.saturating_mul(if doubles { 32 } else { 160 })) {
                    return Err(Fail::Memory);
                }
            }
            let x: Vec<T> = (|| {
                let mut z = Vec::with_capacity(n);
                for (a, b) in y.iter().zip(&tr) {
                    z.push(a.add(b)?.floor(&tm)?);
                }
                (0..n)
                    .map(|i| {
                        let mut s = T::small(0);
                        for j in 0..n {
                            s = s.add(&change[i * n + j].mul(&z[j])?)?;
                        }
                        Some(s)
                    })
                    .collect::<Option<Vec<T>>>()
            })()
            .ok_or(Fail::Overflow)?;
            let turn = half && x.iter().find(|a| a.sign() != 0).is_some_and(|a| a.sign() < 0);
            for a in x {
                let a = if turn { a.neg().ok_or(Fail::Overflow)? } else { a };
                if doubles {
                    flat.vectors.push(a.double().ok_or(Fail::Overflow)?);
                } else {
                    kept.vectors.push(a);
                }
            }
            if doubles {
                flat.values.push(q.double().ok_or(Fail::Overflow)?);
            } else {
                kept.values.push(q.clone());
            }
            Ok(!matches!(keep, Keep::First))
        };
        search(&f, Task { low: of(low)?, high, m: tm.clone(), r: &tr, half }, *stop, &mut leaf)?;
        Ok(if doubles {
            let (vectors, values) = sorted(n, &flat.vectors, &flat.values, |a, b| a.total_cmp(b));
            Found::Doubles { vectors, values }
        } else {
            let (vectors, values) = sorted(n, &kept.vectors, &kept.values, |a, b| a.cmp(b));
            Found::Big { vectors: vectors.iter().map(Num::big).collect(), values: values.iter().map(Num::big).collect() }
        })
    }

    fn found(&self, low: &BigInt, high: Option<&BigInt>, m: &BigInt, r: &[BigInt], keep: Keep, host: &mut Host) -> Result<Found, Error> {
        self.both(host, |f, h| f.collect::<i128>(low, high, m, r, &keep, true, h), |f, h| f.collect::<BigInt>(low, high, m, r, &keep, false, h))
    }

    fn origin(&self) -> Vec<BigInt> {
        vec![BigInt::zero(); self.n]
    }

    /// The x with low <= Q(x) <= high, not 0, one of each pair x, -x: the one whose first nonzero entry is positive.
    pub fn short(&self, low: &BigInt, high: &BigInt, host: &mut Host) -> Result<Found, Error> {
        self.found(low, Some(high), &BigInt::one(), &self.origin(), Keep::All, host)
    }

    /// The least nonzero value and the vectors that have it, as `short` gives them.  n = 0: none.
    pub fn minimum(&self, host: &mut Host) -> Result<Found, Error> {
        let start = (0..self.n).map(|i| &self.gram[i * (self.n + 1)]).min().cloned().unwrap_or_default();
        self.found(&BigInt::zero(), Some(&start), &BigInt::one(), &self.origin(), Keep::Least { zero_too: false }, host)
    }

    /// One x with Q(x) = value, or none.
    pub fn represent(&self, value: &BigInt, host: &mut Host) -> Result<Found, Error> {
        self.found(value, Some(value), &BigInt::one(), &self.origin(), Keep::First, host)
    }

    /// All x for which Q(x - t/m) is least; the values are m^2 times that.  m >= 1.
    pub fn closest(&self, m: &BigInt, t: &[BigInt], host: &mut Host) -> Result<Found, Error> {
        if t.len() != self.n || !m.is_positive() {
            return Err(Error::Sizes);
        }
        // (x - t/m = U (y - U^-1 t / m))
        let r: Vec<BigInt> = (0..self.n).map(|i| (0..self.n).map(|j| &self.back[i * self.n + j] * &t[j]).sum()).collect();
        self.found(&BigInt::zero(), None, m, &r, Keep::Least { zero_too: true }, host)
    }

    /// The numbers of all x with Q(x) = 0, 1, ..., bound.
    pub fn theta(&self, bound: usize, host: &mut Host) -> Result<Vec<u64>, Error> {
        fn count<T: Num>(form: &Form, bound: usize, host: &mut Host) -> Result<Vec<u64>, Fail> {
            let f = form.triangle::<T>()?;
            let Host { stop, room } = host;
            if !room(bound.saturating_add(1).saturating_mul(8)) {
                return Err(Fail::Memory);
            }
            let mut counts = vec![0u64; bound + 1];
            let r = vec![T::small(0); form.n];
            let high = T::of(&BigInt::from(bound)).ok_or(Fail::Overflow)?;
            search(&f, Task { low: T::small(0), high, m: T::small(1), r: &r, half: true }, *stop, &mut |_, q, _| {
                // (0 <= q <= bound: a double holds it, as bound is a length)
                let k = q.double().ok_or(Fail::Overflow)? as usize;
                counts[k] += if k == 0 { 1 } else { 2 };
                Ok(true)
            })?;
            Ok(counts)
        }
        self.both(host, |f, h| count::<i128>(f, bound, h), |f, h| count::<BigInt>(f, bound, h))
    }
}

fn sorted<A: Clone>(n: usize, vectors: &[A], values: &[A], cmp: impl Fn(&A, &A) -> std::cmp::Ordering) -> (Vec<A>, Vec<A>) {
    let row = |i: usize| &vectors[i * n..(i + 1) * n];
    let mut order: Vec<usize> = (0..values.len()).collect();
    order.sort_unstable_by(|&i, &j| {
        let entries = || row(i).iter().zip(row(j)).map(|(a, b)| cmp(a, b)).find(|c| c.is_ne()).unwrap_or(std::cmp::Ordering::Equal);
        cmp(&values[i], &values[j]).then_with(entries)
    });
    (order.iter().flat_map(|&i| row(i).iter().cloned()).collect(), order.iter().map(|&i| values[i].clone()).collect())
}
