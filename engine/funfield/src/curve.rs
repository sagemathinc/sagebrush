//! Elliptic curves over k(t), k finite: the places of bad reduction with Kodaira type, conductor exponent, Tamagawa
//! number and minimal discriminant.  The model is made integral first (F5); then every place that divides its
//! discriminant is looked at by Tate's algorithm, the infinite one as s = 0.

use crate::local::{word, AtPi, AtZero, Digits, Tower};
use crate::{Element, Fq, Place, Poly, Polys, RationalField};
use sagebrush_ec_local::weierstrass::Invariants;
use sagebrush_ec_local::{local_data, quick, tate, Kodaira, Local, LocalData, Model, Quad};

/// y^2 + a1 xy + a3 y = x^3 + a2 x^2 + a4 x + a6 over k(t), with an integral model at the finite places and one at
/// the infinite place.
#[derive(Clone, Debug)]
pub struct Curve {
    /// D: the model is a_i D^i
    pub scale: Poly,
    /// a1, a2, a3, a4, a6 in k[t]
    pub model: [Poly; 5],
    /// n: at infinity the model is s^(i n) a_i(1/s)
    pub twist: usize,
    /// the discriminant of `model`, not 0
    pub disc: Poly,
    pub c4: Poly,
    pub c6: Poly,
}

/// The reduction at a place.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Reduction {
    pub place: Place,
    pub data: LocalData,
}

const WEIGHTS: [usize; 5] = [1, 2, 3, 4, 6];

fn power(r: &Polys, a: &[Fq], n: usize) -> Poly {
    (0..n).fold(vec![1], |b, _| r.mul(&b, a))
}

/// f(t + a).
fn moved(r: &Polys, f: &[Fq], a: Fq) -> Poly {
    let mut f = f.to_vec();
    if a != 0 {
        let k = r.field();
        for i in 0..f.len() {
            for j in (i..f.len() - 1).rev() {
                f[j] = k.add(f[j], k.mul(a, f[j + 1]));
            }
        }
    }
    f
}

impl Curve {
    /// None if the discriminant is 0.
    pub fn new(k: &RationalField, a: &[Element; 5]) -> Option<Curve> {
        let r = k.ring();
        // D = the product of pi^e, e the maximum of ceil(-v(a_i)/i)
        let mut parts: Vec<(Poly, usize)> = vec![];
        for (x, w) in a.iter().zip(WEIGHTS) {
            if x.den().len() > 1 {
                for (pi, e) in r.factor(x.den()) {
                    let e = e.div_ceil(w);
                    match parts.iter_mut().find(|(o, _)| *o == pi) {
                        Some((_, n)) => *n = e.max(*n),
                        None => parts.push((pi, e)),
                    }
                }
            }
        }
        let scale = parts.iter().fold(vec![1], |d, (pi, e)| r.mul(&d, &power(r, pi, *e)));
        let model = std::array::from_fn(|i| {
            if scale.len() == 1 {
                return a[i].num().to_vec();
            }
            r.exact(&r.mul(a[i].num(), &power(r, &scale, WEIGHTS[i])), a[i].den()).expect("the scale clears denominators")
        });
        Curve::integral(r, model, scale)
    }

    fn integral(r: &Polys, model: [Poly; 5], scale: Poly) -> Option<Curve> {
        let twist = model.iter().zip(WEIGHTS).map(|(a, w)| a.len().saturating_sub(1).div_ceil(w)).max()?;
        let Invariants { disc, c4, c6, .. } = Model(model.clone()).invariants(&AtZero::new(r));
        (!disc.is_empty()).then_some(Curve { scale, model, twist, disc, c4, c6 })
    }

    /// The model at the infinite place: s^(i n) a_i(1/s), in s.
    pub fn at_infinity(&self, r: &Polys) -> [Poly; 5] {
        std::array::from_fn(|i| {
            let a = &self.model[i];
            if a.is_empty() {
                return vec![];
            }
            let mut b = vec![0; WEIGHTS[i] * self.twist + 1 - a.len()];
            b.extend(a.iter().rev());
            r.trim(b)
        })
    }

    /// v of the discriminant of the integral model at the infinite place.
    fn disc_at_infinity(&self) -> usize {
        12 * self.twist + 1 - self.disc.len()
    }

    /// The local data at a place, and whatever `with` makes of the valuation and the integral model there.
    fn at<T>(&self, r: &Polys, p: &Place, with: impl Answer<T>) -> T {
        let q = r.field().q();
        match p {
            Place::Infinite => with.answer(&AtZero::new(r), Model(self.at_infinity(r)), q),
            Place::Finite(pi) if pi.len() == 2 => {
                let a = r.field().neg(pi[0]);
                with.answer(&AtZero::new(r), Model(std::array::from_fn(|i| moved(r, &self.model[i], a))), q)
            }
            Place::Finite(pi) => match word(r, pi) {
                Some(k) => with.answer(&AtPi::new(r, pi, k), Model(self.model.clone()), q),
                None => with.answer(&AtPi::new(r, pi, Tower::new(r, pi)), Model(self.model.clone()), q),
            },
        }
    }

    /// The local data from c4, c6 and v = v(disc) of the integral model there, where these decide; p > 3.
    fn by_invariants(&self, r: &Polys, p: &Place, v: u32) -> Option<LocalData> {
        let i = |c4, c6| Invariants { b2: vec![], b4: vec![], b6: vec![], b8: vec![], c4, c6, disc: vec![] };
        match p {
            Place::Infinite => {
                let s = |a: &[Fq], w: usize| {
                    if a.is_empty() {
                        return vec![];
                    }
                    // s^(w n) a(1/s)
                    let mut b = vec![0; w * self.twist + 1 - a.len()];
                    b.extend(a.iter().rev());
                    r.trim(b)
                };
                quick(&AtZero::new(r), &i(s(&self.c4, 4), s(&self.c6, 6)), v)
            }
            Place::Finite(pi) if pi.len() == 2 => {
                let a = r.field().neg(pi[0]);
                quick(&AtZero::new(r), &i(moved(r, &self.c4, a), moved(r, &self.c6, a)), v)
            }
            Place::Finite(pi) => match word(r, pi) {
                Some(k) => quick(&AtPi::new(r, pi, k), &i(self.c4.clone(), self.c6.clone()), v),
                None => quick(&AtPi::new(r, pi, Tower::new(r, pi)), &i(self.c4.clone(), self.c6.clone()), v),
            },
        }
    }

    pub fn reduction(&self, k: &RationalField, p: &Place) -> LocalData {
        self.at(k.ring(), p, Quick)
    }

    /// The same by Tate's algorithm alone.
    pub fn reduction_by_tate(&self, k: &RationalField, p: &Place) -> LocalData {
        self.at(k.ring(), p, Tate)
    }

    /// The places of bad reduction, in order.
    pub fn bad(&self, k: &RationalField) -> Vec<Reduction> {
        let mut out = vec![];
        let easy = k.constants().p() > 3;
        let mut look = |place: Place, v: usize| {
            let data = easy.then(|| self.by_invariants(k.ring(), &place, v as u32)).flatten().unwrap_or_else(|| self.reduction(k, &place));
            if data.kodaira != Kodaira::I(0) {
                out.push(Reduction { place, data });
            }
        };
        for (pi, e) in k.ring().factor(&self.disc) {
            look(Place::Finite(pi), e);
        }
        if self.disc_at_infinity() > 0 {
            look(Place::Infinite, self.disc_at_infinity());
        }
        out
    }

    /// The number of points of the reduction at a place of good reduction, by looking at every x; None if the
    /// reduction is bad or the residue field has 2^64 or more elements.  Slow: for tests and small places.
    pub fn count(&self, k: &RationalField, p: &Place) -> Option<u64> {
        self.at(k.ring(), p, Count(p.degree()))
    }
}

/// The bad places of many curves in one call, None for a curve with discriminant 0; each curve as `Curve::bad` does it.  Uses
/// all processors; `threads` or the variable SAGEBRUSH_THREADS limits it, and the answer is the same for every number.
pub fn bad_reductions(k: &RationalField, curves: &[[Element; 5]], threads: Option<usize>) -> Vec<Option<Vec<Reduction>>> {
    crate::many(curves, 2, threads, |a| {
        sagebrush_interrupt::check();
        Curve::new(k, a).map(|c| c.bad(k))
    })
}

/// What to do with a valuation and a model: the type of the residue field depends on the place.
trait Answer<T> {
    fn answer<K: Digits, L: Local<R = Poly, K = K>>(self, l: &L, a: Model<Poly>, q: u64) -> T;
}

struct Quick;
impl Answer<LocalData> for Quick {
    fn answer<K: Digits, L: Local<R = Poly, K = K>>(self, l: &L, a: Model<Poly>, _: u64) -> LocalData {
        local_data(l, &a).expect("the discriminant isn't 0")
    }
}

struct Tate;
impl Answer<LocalData> for Tate {
    fn answer<K: Digits, L: Local<R = Poly, K = K>>(self, l: &L, a: Model<Poly>, _: u64) -> LocalData {
        tate(l, &a).expect("the discriminant isn't 0").0
    }
}

/// (with the degree of the place)
struct Count(usize);
impl Answer<Option<u64>> for Count {
    fn answer<K: Digits, L: Local<R = Poly, K = K>>(self, l: &L, a: Model<Poly>, q: u64) -> Option<u64> {
        let (data, min) = tate(l, &a).expect("the discriminant isn't 0");
        if data.kodaira != Kodaira::I(0) {
            return None;
        }
        let k = l.field();
        let [a1, a2, a3, a4, a6] = min.model.0.map(|x| l.residue(&x, 0));
        let mut n = 1;
        for i in 0..q.checked_pow(self.0 as u32)? {
            sagebrush_interrupt::check();
            let x = k.nth(i, q);
            let b = k.add(&k.mul(&a1, &x), &a3);
            let mut c = k.add(&x, &a2);
            c = k.add(&k.mul(&c, &x), &a4);
            c = k.add(&k.mul(&c, &x), &a6);
            n += match k.quadratic(&k.int(1), &b, &k.neg(&c)) {
                Quad::Double(_) => 1,
                Quad::Split => 2,
                Quad::Inert => 0,
            };
        }
        Some(n)
    }
}
