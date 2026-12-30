//! Residue fields, and the roots of quadratics and cubics over finite ones.

/// The roots of a T^2 + b T + c over a field.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Quad<F> {
    Double(F),
    /// two different roots in the field
    Split,
    /// two different roots, not in the field
    Inert,
}

/// The roots of a monic cubic.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Cubic<F> {
    /// three different roots over the closure, so many of them in the field
    Distinct(u32),
    Double(F),
    Triple(F),
}

/// A perfect field, finite or not, of any characteristic.
pub trait Residue {
    type F: Clone + PartialEq + std::fmt::Debug;

    /// 0 for the characteristic 0.
    fn characteristic(&self) -> u64;
    fn int(&self, n: i64) -> Self::F;
    fn add(&self, x: &Self::F, y: &Self::F) -> Self::F;
    fn sub(&self, x: &Self::F, y: &Self::F) -> Self::F;
    fn mul(&self, x: &Self::F, y: &Self::F) -> Self::F;
    /// The inverse of x != 0.
    fn inv(&self, x: &Self::F) -> Self::F;
    fn is_zero(&self, x: &Self::F) -> bool;

    fn neg(&self, x: &Self::F) -> Self::F {
        self.sub(&self.int(0), x)
    }
    fn scale(&self, n: i64, x: &Self::F) -> Self::F {
        self.mul(&self.int(n), x)
    }
    fn div(&self, x: &Self::F, y: &Self::F) -> Self::F {
        self.mul(x, &self.inv(y))
    }

    /// The p-th root; asked for only in characteristic p = 2 and 3.
    fn proot(&self, x: &Self::F) -> Self::F;
    fn is_square(&self, x: &Self::F) -> bool;
    /// The roots of a T^2 + b T + c, a != 0.
    fn quadratic(&self, a: &Self::F, b: &Self::F, c: &Self::F) -> Quad<Self::F>;
    /// The number of roots in the field of T^3 + b T^2 + c T + d, which has
    /// three different ones over the closure.
    fn cubic_roots(&self, b: &Self::F, c: &Self::F, d: &Self::F) -> u32;

    /// The roots of T^3 + b T^2 + c T + d.
    fn cubic(&self, b: &Self::F, c: &Self::F, d: &Self::F) -> Cubic<Self::F> {
        let m = |x: &Self::F, y: &Self::F| self.mul(x, y);
        let (bb, bc, cc) = (m(b, b), m(b, c), m(c, c));
        // b^2 c^2 - 4 c^3 - 4 b^3 d - 27 d^2 + 18 b c d
        let mut disc = self.sub(&m(&bb, &cc), &self.scale(4, &m(&cc, c)));
        disc = self.sub(&disc, &self.scale(4, &m(&m(&bb, b), d)));
        disc = self.sub(&disc, &self.scale(27, &m(d, d)));
        disc = self.add(&disc, &self.scale(18, &m(&bc, d)));
        if !self.is_zero(&disc) {
            return Cubic::Distinct(self.cubic_roots(b, c, d));
        }
        let e = self.sub(&bb, &self.scale(3, c));
        match (self.is_zero(&e), self.characteristic()) {
            (true, 3) => Cubic::Triple(self.proot(&self.neg(d))),
            (true, _) => Cubic::Triple(self.neg(&self.div(b, &self.int(3)))),
            (false, 2) => Cubic::Double(self.proot(c)),
            (false, _) => Cubic::Double(self.div(&self.sub(&self.scale(9, d), &bc), &self.scale(2, &e))),
        }
    }
}

/// A finite field.  The functions of the module `finite` give it what
/// `Residue` asks for, a line each (as in zp.rs).
pub trait Finite: Residue {
    /// The degree over the prime field.
    fn degree(&self) -> u32;

    /// x^p.
    fn frobenius(&self, x: &Self::F) -> Self::F {
        finite::pow(self, x, self.characteristic())
    }
}

pub mod finite {
    //! Roots over a finite field with q = p^f elements.
    use super::{Finite, Quad};

    pub fn pow<K: Finite + ?Sized>(k: &K, x: &K::F, mut e: u64) -> K::F {
        let (mut r, mut b) = (k.int(1), x.clone());
        while e > 0 {
            if e & 1 == 1 {
                r = k.mul(&r, &b);
            }
            e >>= 1;
            if e > 0 {
                b = k.mul(&b, &b);
            }
        }
        r
    }

    /// The p-th root: x^(p^(f - 1)).
    pub fn proot<K: Finite + ?Sized>(k: &K, x: &K::F) -> K::F {
        (1..k.degree()).fold(x.clone(), |y, _| k.frobenius(&y))
    }

    /// For odd q and x != 0 whether x^((q - 1)/2) = 1, with
    /// (q - 1)/2 = (p - 1)/2 (1 + p + ... + p^(f - 1)).
    pub fn is_square<K: Finite + ?Sized>(k: &K, x: &K::F) -> bool {
        let p = k.characteristic();
        if p == 2 || k.is_zero(x) {
            return true;
        }
        let (mut norm, mut y) = (x.clone(), x.clone());
        for _ in 1..k.degree() {
            y = k.frobenius(&y);
            norm = k.mul(&norm, &y);
        }
        pow(k, &norm, (p - 1) / 2) == k.int(1)
    }

    pub fn quadratic<K: Finite + ?Sized>(k: &K, a: &K::F, b: &K::F, c: &K::F) -> Quad<K::F> {
        if k.characteristic() == 2 {
            if k.is_zero(b) {
                return Quad::Double(k.proot(&k.div(c, a)));
            }
            // T = (b/a) Z: Z^2 + Z + ac/b^2, solvable iff the trace is 0
            let z = k.div(&k.mul(a, c), &k.mul(b, b));
            let (mut trace, mut y) = (z.clone(), z);
            for _ in 1..k.degree() {
                y = k.mul(&y, &y);
                trace = k.add(&trace, &y);
            }
            return if k.is_zero(&trace) { Quad::Split } else { Quad::Inert };
        }
        let d = k.sub(&k.mul(b, b), &k.scale(4, &k.mul(a, c)));
        if k.is_zero(&d) {
            Quad::Double(k.neg(&k.div(b, &k.scale(2, a))))
        } else if k.is_square(&d) {
            Quad::Split
        } else {
            Quad::Inert
        }
    }

    /// The degree of the cubic's gcd with T^q - T.
    pub fn cubic_roots<K: Finite + ?Sized>(k: &K, b: &K::F, c: &K::F, d: &K::F) -> u32 {
        let zero = k.int(0);
        // (constant term first)
        let mulmod = |x: &[K::F; 3], y: &[K::F; 3]| -> [K::F; 3] {
            let mut z: [K::F; 5] = std::array::from_fn(|_| zero.clone());
            for i in 0..3 {
                for j in 0..3 {
                    z[i + j] = k.add(&z[i + j], &k.mul(&x[i], &y[j]));
                }
            }
            for n in [4, 3] {
                let t = z[n].clone();
                z[n - 1] = k.sub(&z[n - 1], &k.mul(&t, b));
                z[n - 2] = k.sub(&z[n - 2], &k.mul(&t, c));
                z[n - 3] = k.sub(&z[n - 3], &k.mul(&t, d));
            }
            let [x, y, z, _, _] = z;
            [x, y, z]
        };
        let one = [k.int(1), zero.clone(), zero.clone()];
        let mut h = [zero.clone(), k.int(1), zero.clone()];
        for _ in 0..k.degree() {
            let (mut e, mut base, mut r) = (k.characteristic(), h, one.clone());
            while e > 0 {
                if e & 1 == 1 {
                    r = mulmod(&r, &base);
                }
                e >>= 1;
                if e > 0 {
                    base = mulmod(&base, &base);
                }
            }
            h = r;
        }
        h[1] = k.sub(&h[1], &k.int(1));
        let mut f = vec![d.clone(), c.clone(), b.clone(), k.int(1)];
        let mut g = h.to_vec();
        loop {
            while g.last().is_some_and(|x| k.is_zero(x)) {
                g.pop();
            }
            let Some(lead) = g.last() else {
                return f.len() as u32 - 1;
            };
            let lead = k.inv(lead);
            while f.len() >= g.len() {
                let t = k.mul(&f[f.len() - 1], &lead);
                let at = f.len() - g.len();
                for (i, x) in g.iter().enumerate() {
                    f[at + i] = k.sub(&f[at + i], &k.mul(&t, x));
                }
                f.pop();
            }
            std::mem::swap(&mut f, &mut g);
        }
    }
}
