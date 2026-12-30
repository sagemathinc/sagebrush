//! The rational function field k(t) over a finite field k and its places.  SPEC.md has the statements used, F1 to
//! F12, each with its proof.  A finite place is prepared once (`Place::finite`) and then used many times; what takes
//! many places or many elements runs on all processors there are, with the same code as for one.

mod curve;
mod local;
mod place;

pub use curve::{bad_reductions, Curve, Reduction};
pub use sagebrush_ec_local::{Kodaira, LocalData};
pub use place::{count_places, places, Place, PlaceError};
pub use sagebrush_fq::{poly::Poly, poly::Polys, Fq, ResidueField};

/// The threads a call may use: the processors there are, at most SAGEBRUSH_THREADS and `asked` where these are given.
#[cfg(feature = "parallel")]
fn threads(asked: Option<usize>) -> usize {
    let given = std::env::var("SAGEBRUSH_THREADS").ok().and_then(|v| v.parse().ok());
    let there = std::thread::available_parallelism().map_or(1, |n| n.get());
    [given, asked].into_iter().flatten().fold(there, usize::min).max(1)
}

/// f(x) for each x, in order; lists of at least `least` with the feature `parallel` on that many threads, else one after
/// another.
fn many<A: Sync, T: Send, F: Fn(&A) -> T + Sync + Send>(xs: &[A], least: usize, asked: Option<usize>, f: F) -> Vec<T> {
    #[cfg(feature = "parallel")]
    {
        let n = threads(asked).min(xs.len());
        if n > 1 && xs.len() >= least {
            return sagebrush_par::install(n, || sagebrush_par::map_slice(xs, f));
        }
    }
    let _ = (least, asked);
    xs.iter().map(f).collect()
}

/// k(t).
#[derive(Clone, Debug)]
pub struct RationalField {
    ring: Polys,
}

/// An element of k(t): num/den in lowest terms, den monic.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Element {
    num: Poly,
    den: Poly,
}

/// A divisor: different places, none with coefficient 0; the finite ones first, by degree and coefficients.
pub type Divisor = Vec<(Place, i64)>;

impl Element {
    pub fn num(&self) -> &[Fq] {
        &self.num
    }
    pub fn den(&self) -> &[Fq] {
        &self.den
    }
    pub fn is_zero(&self) -> bool {
        self.num.is_empty()
    }
}

impl RationalField {
    pub fn new(k: ResidueField) -> RationalField {
        RationalField { ring: Polys::new(k) }
    }

    /// k[t].
    pub fn ring(&self) -> &Polys {
        &self.ring
    }

    pub fn constants(&self) -> &ResidueField {
        self.ring.field()
    }

    /// num/den, None for den = 0.
    pub fn element(&self, num: &[Fq], den: &[Fq]) -> Option<Element> {
        let r = &self.ring;
        let (num, den) = (r.trim(num.to_vec()), r.trim(den.to_vec()));
        let c = r.field().inv(*den.last()?)?;
        let g = r.gcd(&num, &den);
        let part = |a: &[Fq]| if g.len() == 1 { a.to_vec() } else { r.divrem(a, &g).0 };
        Some(Element { num: r.scale(&part(&num), c), den: r.scale(&part(&den), c) })
    }

    pub fn polynomial(&self, a: &[Fq]) -> Element {
        Element { num: self.ring.trim(a.to_vec()), den: vec![1] }
    }

    pub fn add(&self, x: &Element, y: &Element) -> Element {
        let r = &self.ring;
        let num = r.add(&r.mul(&x.num, &y.den), &r.mul(&y.num, &x.den));
        self.element(&num, &r.mul(&x.den, &y.den)).expect("a denominator isn't 0")
    }

    pub fn neg(&self, x: &Element) -> Element {
        Element { num: self.ring.neg(&x.num), den: x.den.clone() }
    }

    pub fn mul(&self, x: &Element, y: &Element) -> Element {
        let r = &self.ring;
        self.element(&r.mul(&x.num, &y.num), &r.mul(&x.den, &y.den)).expect("a denominator isn't 0")
    }

    /// 1/x, None for x = 0.
    pub fn inv(&self, x: &Element) -> Option<Element> {
        self.element(&x.den, &x.num)
    }

    /// div(x), zeros positive (F6); None for x = 0.
    pub fn divisor(&self, x: &Element) -> Option<Divisor> {
        if x.is_zero() {
            return None;
        }
        let mut out: Divisor = vec![];
        for (a, sign) in [(&x.num, 1), (&x.den, -1)] {
            for (pi, e) in self.ring.factor(a) {
                out.push((Place::known(&self.ring, pi), sign * e as i64));
            }
        }
        out.sort_by(|a, b| a.0.order(&b.0));
        let n = x.den.len() as i64 - x.num.len() as i64;
        if n != 0 {
            out.push((Place::Infinite, n));
        }
        Some(out)
    }

    /// v_P(x) for each place, None for x = 0: one call for many.
    pub fn valuations(&self, places: &[Place], x: &Element) -> Vec<Option<i64>> {
        many(places, 256, None, |p| p.valuation(self, x))
    }
}
