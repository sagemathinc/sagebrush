//! y^2 + a1 xy + a3 y = x^3 + a2 x^2 + a4 x + a6 over the ring of a `Local`.
//! No formula divides, so they hold in characteristic 2 and 3.

use crate::Local;

/// The coefficients a1, a2, a3, a4, a6.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Model<R>(pub [R; 5]);

pub struct Invariants<R> {
    pub b2: R,
    pub b4: R,
    pub b6: R,
    pub b8: R,
    pub c4: R,
    pub c6: R,
    pub disc: R,
}

/// The sum of n_i x_i.
pub(crate) fn sum<L: Local>(l: &L, terms: &[(i64, L::R)]) -> L::R {
    let mut s = l.int(0);
    for (n, x) in terms {
        s = match n {
            1 => l.add(&s, x),
            -1 => l.sub(&s, x),
            _ => l.add(&s, &l.scale(*n, x)),
        };
    }
    s
}

impl<R: Clone> Model<R> {
    pub fn invariants<L: Local<R = R>>(&self, l: &L) -> Invariants<R> {
        let [a1, a2, a3, a4, a6] = &self.0;
        let m = |x: &R, y: &R| l.mul(x, y);
        let a11 = m(a1, a1);
        let a33 = m(a3, a3);
        let b2 = sum(l, &[(1, a11.clone()), (4, a2.clone())]);
        let b4 = sum(l, &[(2, a4.clone()), (1, m(a1, a3))]);
        let b6 = sum(l, &[(1, a33.clone()), (4, a6.clone())]);
        let b8 = sum(l, &[(1, m(&a11, a6)), (4, m(a2, a6)), (-1, m(&m(a1, a3), a4)), (1, m(a2, &a33)), (-1, m(a4, a4))]);
        let b22 = m(&b2, &b2);
        let b24 = m(&b2, &b4);
        let c4 = sum(l, &[(1, b22.clone()), (-24, b4.clone())]);
        let c6 = sum(l, &[(-1, m(&b22, &b2)), (36, b24.clone()), (-216, b6.clone())]);
        let disc = sum(l, &[(-1, m(&b22, &b8)), (-8, m(&m(&b4, &b4), &b4)), (-27, m(&b6, &b6)), (9, m(&b24, &b6))]);
        Invariants { b2, b4, b6, b8, c4, c6, disc }
    }

    /// The model for x = X + r, y = Y + s X + t.
    pub fn change<L: Local<R = R>>(&self, l: &L, r: &R, s: &R, t: &R) -> Model<R> {
        let [a1, a2, a3, a4, a6] = &self.0;
        let m = |x: &R, y: &R| l.mul(x, y);
        let rr = m(r, r);
        let tail = l.add(t, &m(r, s)); // t + rs
        Model([
            sum(l, &[(1, a1.clone()), (2, s.clone())]),
            sum(l, &[(1, a2.clone()), (-1, m(s, a1)), (3, r.clone()), (-1, m(s, s))]),
            sum(l, &[(1, a3.clone()), (1, m(r, a1)), (2, t.clone())]),
            sum(l, &[(1, a4.clone()), (-1, m(s, a3)), (2, m(r, a2)), (-1, m(&tail, a1)), (3, rr.clone()), (-2, m(s, t))]),
            sum(l, &[(1, a6.clone()), (1, m(r, a4)), (1, m(&rr, a2)), (1, m(&rr, r)), (-1, m(t, a3)), (-1, m(t, t)), (-1, m(&m(r, t), a1))]),
        ])
    }
}
