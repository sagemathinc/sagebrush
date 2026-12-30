//! Tate's algorithm: the steps S1 to S11 of SPEC.md, and the quick way in
//! residue characteristic at least 5.

use crate::residue::{Cubic, Quad, Residue};
use crate::weierstrass::{Invariants, Model};
use crate::Local;

/// The type of the special fibre.  I(0) is good reduction.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Kodaira {
    I(u32),
    II,
    III,
    IV,
    IStar(u32),
    IVStar,
    IIIStar,
    IIStar,
}

impl Kodaira {
    /// The number of components of the special fibre.
    pub fn components(self) -> u32 {
        match self {
            Kodaira::I(0) | Kodaira::II => 1,
            Kodaira::I(n) => n,
            Kodaira::III => 2,
            Kodaira::IV => 3,
            Kodaira::IStar(n) => n + 5,
            Kodaira::IVStar => 7,
            Kodaira::IIIStar => 8,
            Kodaira::IIStar => 9,
        }
    }
}

impl std::fmt::Display for Kodaira {
    fn fmt(&self, o: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Kodaira::I(n) => write!(o, "I{n}"),
            Kodaira::IStar(n) => write!(o, "I{n}*"),
            Kodaira::II => o.write_str("II"),
            Kodaira::III => o.write_str("III"),
            Kodaira::IV => o.write_str("IV"),
            Kodaira::IVStar => o.write_str("IV*"),
            Kodaira::IIIStar => o.write_str("III*"),
            Kodaira::IIStar => o.write_str("II*"),
        }
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct LocalData {
    pub kodaira: Kodaira,
    /// the conductor's exponent
    pub f: u32,
    /// the Tamagawa number
    pub c: u32,
    /// for multiplicative reduction, whether it is split
    pub split: Option<bool>,
    /// v of the minimal discriminant
    pub v_disc: u32,
    /// how many times the model was divided by w
    pub rounds: u32,
}

impl LocalData {
    fn new(kodaira: Kodaira, v_disc: u32, c: u32, split: Option<bool>, rounds: u32) -> LocalData {
        // f = v(disc) - m + 1 (Ogg, Saito); good reduction has f = 0
        let f = v_disc + 1 - kodaira.components();
        LocalData { kodaira, f, c, split, v_disc, rounds }
    }
}

/// A minimal model and how it was reached: for each round the change
/// [r, s, t], after which (all rounds but the last) a_i is divided by w^i.
#[derive(Clone, Debug)]
pub struct Minimal<R> {
    pub model: Model<R>,
    pub changes: Vec<[R; 3]>,
}

/// The local data of a model with integral coefficients, None when its
/// discriminant is 0: the quick way where it decides, else Tate's algorithm.
pub fn local_data<L: Local>(l: &L, a: &Model<L::R>) -> Option<LocalData> {
    let i = a.invariants(l);
    let v = l.val(&i.disc)?;
    if v == 0 {
        return Some(LocalData::new(Kodaira::I(0), 0, 1, None, 0));
    }
    quick(l, &i, v).or_else(|| tate(l, a).map(|t| t.0))
}

/// The type from v(c4), v(c6), v(disc) = v, for a residue
/// characteristic other than 2 and 3; None where that isn't enough (I_n*, and residue characteristic
/// 2 and 3).
pub fn quick<L: Local>(l: &L, i: &Invariants<L::R>, v: u32) -> Option<LocalData> {
    let k = l.field();
    if matches!(k.characteristic(), 2 | 3) {
        return None;
    }
    let (v4, v6) = (l.val(&i.c4), l.val(&i.c6));
    // n = min(v(c4)/4, v(c6)/6), rounded down; c4 and c6 are not both 0
    let n = match (v4, v6) {
        (Some(a), Some(b)) => (a / 4).min(b / 6),
        (Some(a), None) => a / 4,
        (None, Some(b)) => b / 6,
        (None, None) => unreachable!("c4 = c6 = 0 makes the discriminant 0"),
    };
    let v = v - 12 * n;
    // the residue of c6 / w^(6n + j), with v(c6) at least that
    let c6 = |j: u32| l.residue(&i.c6, 6 * n + j);
    if v == 0 {
        return Some(LocalData::new(Kodaira::I(0), 0, 1, None, n));
    }
    if v4 == Some(4 * n) {
        let split = k.is_square(&k.neg(&c6(0)));
        let c = if split { v } else { 2 - v % 2 };
        return Some(LocalData::new(Kodaira::I(v), v, c, Some(split), n));
    }
    // B = -c6/864 = -6 c6 / 72^2
    let three = |j| if k.is_square(&k.scale(-6, &c6(j))) { 3 } else { 1 };
    let (kodaira, c) = match v {
        2 => (Kodaira::II, 1),
        3 => (Kodaira::III, 2),
        4 => (Kodaira::IV, three(2)),
        6 => {
            let a = k.neg(&k.div(&l.residue(&i.c4, 4 * n + 2), &k.int(48)));
            let b = k.neg(&k.div(&c6(3), &k.int(864)));
            (Kodaira::IStar(0), 1 + k.cubic_roots(&k.int(0), &a, &b))
        }
        // (I_2*, I_3* and I_4* have v = 8, 9, 10 too, with v(c4) = 2)
        8..=10 if v4 == Some(4 * n + 2) => return None,
        8 => (Kodaira::IVStar, three(4)),
        9 => (Kodaira::IIIStar, 2),
        10 => (Kodaira::IIStar, 1),
        _ => return None,
    };
    Some(LocalData::new(kodaira, v, c, None, n))
}

/// Tate's algorithm for a model with integral coefficients; None when its
/// discriminant is 0.
pub fn tate<L: Local>(l: &L, a: &Model<L::R>) -> Option<(LocalData, Minimal<L::R>)> {
    let zero = l.int(0);
    let mut a = a.clone();
    let mut changes = Vec::new();
    let mut v = l.val(&a.invariants(l).disc)?;
    for rounds in 0.. {
        sagebrush_interrupt::check();
        // the change of this round so far
        let mut total = [zero.clone(), zero.clone(), zero.clone()];
        let done = one_round(l, &mut a, &mut total, v);
        changes.push(total);
        if let Some((kodaira, c, split)) = done {
            return Some((LocalData::new(kodaira, v, c, split, rounds), Minimal { model: a, changes }));
        }
        // S11: not minimal
        let [a1, a2, a3, a4, a6] = &a.0;
        a = Model([l.shift(a1, 1), l.shift(a2, 2), l.shift(a3, 3), l.shift(a4, 4), l.shift(a6, 6)]);
        v -= 12;
    }
    unreachable!("v(disc) drops by 12 in each round")
}

type Found = (Kodaira, u32, Option<bool>);

/// S1 to S10 for the model a with v(disc) = v; None when it isn't minimal,
/// and then w^i divides a_i.
fn one_round<L: Local>(l: &L, a: &mut Model<L::R>, total: &mut [L::R; 3], v: u32) -> Option<Found> {
    let k = l.field();
    let zero = l.int(0);
    // [r, s, t] after what was done in this round: x = X + r, y = Y + sX + t
    // after x = X + R, y = Y + SX + T is [R + r, S + s, T + t + S r].
    let mut change = |a: &mut Model<L::R>, r: L::R, s: L::R, t: L::R| {
        *a = a.change(l, &r, &s, &t);
        total[2] = l.add(&total[2], &l.add(&t, &l.mul(&total[1], &r)));
        total[0] = l.add(&total[0], &r);
        total[1] = l.add(&total[1], &s);
    };
    let two = |q: &Quad<_>, yes: u32, no: u32| match q {
        Quad::Split => Some(yes),
        Quad::Inert => Some(no),
        Quad::Double(_) => None,
    };
    let double = |q: Quad<<L::K as Residue>::F>| match q {
        Quad::Double(x) => x,
        _ => unreachable!("a double root"),
    };

    if v == 0 {
        return Some((Kodaira::I(0), 1, None)); // S1
    }
    // S2
    let i = a.invariants(l);
    let red = |x: &L::R| l.residue(x, 0);
    let [a1, a2, a3, a4, a6] = [0, 1, 2, 3, 4].map(|j| red(&a.0[j]));
    let (b2, b4, b6) = (red(&i.b2), red(&i.b4), red(&i.b6));
    let (x, y) = match k.characteristic() {
        2 if k.is_zero(&a1) => {
            let x = k.proot(&a4);
            let fx = k.add(&k.mul(&k.add(&k.mul(&k.add(&x, &a2), &x), &a4), &x), &a6);
            (x, k.proot(&fx))
        }
        2 => {
            let x = k.div(&a3, &a1);
            let y = k.div(&k.add(&k.mul(&x, &x), &a4), &a1);
            (x, y)
        }
        3 => {
            let x = if k.is_zero(&b2) { k.proot(&k.neg(&b6)) } else { k.neg(&k.div(&b4, &b2)) };
            let y = k.add(&k.mul(&a1, &x), &a3);
            (x, y)
        }
        _ => {
            let c4 = red(&i.c4);
            let x = if k.is_zero(&c4) {
                k.neg(&k.div(&b2, &k.int(12)))
            } else {
                k.div(&k.sub(&k.scale(18, &b6), &k.mul(&b2, &b4)), &c4)
            };
            let y = k.neg(&k.div(&k.add(&k.mul(&a1, &x), &a3), &k.int(2)));
            (x, y)
        }
    };
    change(a, l.lift(&x, 0), zero.clone(), l.lift(&y, 0));
    let i = a.invariants(l);
    if !l.divides(1, &i.b2) {
        let split = k.quadratic(&k.int(1), &l.residue(&a.0[0], 0), &k.neg(&l.residue(&a.0[1], 0))) == Quad::Split;
        return Some((Kodaira::I(v), if split { v } else { 2 - v % 2 }, Some(split)));
    }
    if !l.divides(2, &a.0[4]) {
        return Some((Kodaira::II, 1, None)); // S3
    }
    if !l.divides(3, &i.b8) {
        return Some((Kodaira::III, 2, None)); // S4
    }
    // Y^2 + a3[j] Y - a6[2j]
    let in_y = |a: &Model<L::R>, j: u32| k.quadratic(&k.int(1), &l.residue(&a.0[2], j), &k.neg(&l.residue(&a.0[4], 2 * j)));
    if !l.divides(3, &i.b6) {
        // S5 (the discriminant of the quadratic is b6[2], not 0)
        return Some((Kodaira::IV, if in_y(a, 1) == Quad::Split { 3 } else { 1 }, None));
    }
    // S6
    let (s, t) = if k.characteristic() == 2 {
        (k.proot(&l.residue(&a.0[1], 0)), k.proot(&l.residue(&a.0[4], 2)))
    } else {
        let half = k.neg(&k.inv(&k.int(2)));
        (k.mul(&half, &l.residue(&a.0[0], 0)), k.mul(&half, &l.residue(&a.0[2], 1)))
    };
    change(a, zero.clone(), l.lift(&s, 0), l.lift(&t, 1));
    match k.cubic(&l.residue(&a.0[1], 1), &l.residue(&a.0[3], 2), &l.residue(&a.0[4], 3)) {
        Cubic::Distinct(roots) => Some((Kodaira::IStar(0), 1 + roots, None)),
        Cubic::Double(x) => {
            // S7
            change(a, l.lift(&x, 1), zero.clone(), zero.clone());
            let mut j = 1;
            loop {
                sagebrush_interrupt::check();
                let q = in_y(a, j + 1);
                if let Some(c) = two(&q, 4, 2) {
                    return Some((Kodaira::IStar(2 * j - 1), c, None));
                }
                change(a, zero.clone(), zero.clone(), l.lift(&double(q), j + 1));
                let q = k.quadratic(&l.residue(&a.0[1], 1), &l.residue(&a.0[3], j + 2), &l.residue(&a.0[4], 2 * j + 3));
                if let Some(c) = two(&q, 4, 2) {
                    return Some((Kodaira::IStar(2 * j), c, None));
                }
                change(a, l.lift(&double(q), j + 1), zero.clone(), zero.clone());
                j += 1;
            }
        }
        Cubic::Triple(x) => {
            // S8
            change(a, l.lift(&x, 1), zero.clone(), zero.clone());
            let q = in_y(a, 2);
            if let Some(c) = two(&q, 3, 1) {
                return Some((Kodaira::IVStar, c, None));
            }
            // S9
            change(a, zero.clone(), zero.clone(), l.lift(&double(q), 2));
            if !l.divides(4, &a.0[3]) {
                return Some((Kodaira::IIIStar, 2, None));
            }
            // S10
            if !l.divides(6, &a.0[4]) {
                return Some((Kodaira::IIStar, 1, None));
            }
            None
        }
    }
}
