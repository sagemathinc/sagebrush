//! Curves over F_q(t), against laws that a wrong conductor would break.  The strongest: from points counted at every
//! place of small degree, L(T) is a polynomial of degree deg N - 4 with its functional equation.

use sagebrush_funfield::{bad_reductions, places, Curve, Element, Fq, Kodaira, Place, Poly, RationalField, Reduction, ResidueField};
use std::collections::BTreeSet;

struct Rng(u64);
impl Rng {
    fn next(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9e37_79b9_7f4a_7c15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
        z ^ (z >> 31)
    }
    /// degree <= d, often 0
    fn poly(&mut self, k: &RationalField, d: usize) -> Poly {
        if self.next() % 3 == 0 {
            return vec![];
        }
        let n = self.next() as usize % (d + 1) + 1;
        k.ring().trim((0..n).map(|_| self.next() % k.constants().q()).collect())
    }
    fn curve(&mut self, k: &RationalField, d: [usize; 5]) -> [Element; 5] {
        d.map(|d| k.polynomial(&self.poly(k, d)))
    }
}

fn field(p: u64, g: &[u64]) -> RationalField {
    RationalField::new(ResidueField::new(p, g.to_vec()).unwrap())
}

fn conductor(bad: &[Reduction]) -> usize {
    bad.iter().map(|b| b.data.f as usize * b.place.degree()).sum()
}

/// Kodaira type, f, c, split, v(disc) and degree of each bad place: what no change of model or of t may alter.
fn shape(bad: &[Reduction]) -> Vec<String> {
    let mut s: Vec<_> = bad.iter().map(|b| format!("{} {} {} {:?} {} {}", b.data.kodaira, b.data.f, b.data.c, b.data.split, b.data.v_disc, b.place.degree())).collect();
    s.sort();
    s
}

/// The coefficients of L(T) up to T^top, from the Euler factors.
fn series(k: &RationalField, c: &Curve, bad: &[Reduction], top: usize) -> Vec<i128> {
    let q = i128::from(k.constants().q());
    let mut l = vec![0i128; top + 1];
    l[0] = 1;
    for d in 1..=top {
        let mut all = places(k, d, None, usize::MAX).0;
        if d == 1 {
            all.push(Place::Infinite);
        }
        for p in all {
            let n = q.pow(d as u32);
            let (a, b) = match bad.iter().find(|b| b.place == p) {
                None => (n + 1 - i128::from(c.count(k, &p).expect("good reduction")), n),
                Some(b) => (b.data.split.map_or(0, |s| if s { 1 } else { -1 }), 0),
            };
            // divide by 1 - a T^d + b T^(2d)
            for i in d..=top {
                l[i] += a * l[i - d] - if i >= 2 * d { b * l[i - 2 * d] } else { 0 };
            }
        }
    }
    l
}

/// L(T) is a polynomial of degree deg N - 4, with c_(n-i) = +-q^(n-2i) c_i.  Which degrees and types were met.
fn check_l(k: &RationalField, size: [usize; 5], most: usize, tries: u64, seed: u64) -> (BTreeSet<usize>, BTreeSet<String>, usize) {
    let q = i128::from(k.constants().q());
    let mut rng = Rng(seed);
    let (mut degrees, mut kinds, mut done) = (BTreeSet::new(), BTreeSet::new(), 0);
    for _ in 0..tries {
        let a = rng.curve(k, size);
        let Some(c) = Curve::new(k, &a) else { continue };
        let bad = c.bad(k);
        // a curve with good reduction everywhere is one over k; every other one has deg N >= 4
        let deg = conductor(&bad);
        if deg == 0 {
            continue;
        }
        assert!(deg >= 4, "{a:?}: {bad:?}");
        let n = deg - 4;
        if n > most {
            continue;
        }
        let l = series(k, &c, &bad, n + 1);
        assert_eq!(l[n + 1], 0, "{a:?}: {bad:?} {l:?}");
        let sign = if l[n] > 0 { 1 } else { -1 };
        assert_eq!(l[n], sign * q.pow(n as u32), "{a:?}: {bad:?} {l:?}");
        for i in 0..=n / 2 {
            assert_eq!(l[n - i], sign * q.pow((n - 2 * i) as u32) * l[i], "{a:?}: {bad:?} {l:?}");
        }
        degrees.insert(n);
        kinds.extend(bad.iter().map(|b| format!("{} f={}", b.data.kodaira, b.data.f)));
        done += 1;
    }
    println!("q = {q}: {done} curves, degrees {degrees:?}, {kinds:?}");
    (degrees, kinds, done)
}

fn wild(kinds: &BTreeSet<String>) -> usize {
    kinds.iter().filter(|s| s.rsplit('=').next().unwrap().parse::<u32>().unwrap() > 2).count()
}

#[test]
fn l_function_2() {
    let (_, kinds, done) = check_l(&field(2, &[0, 1]), [1, 1, 2, 2, 4], 7, 1500, 1);
    assert!(done > 300 && wild(&kinds) >= 5);
}

#[test]
fn l_function_3() {
    let (_, kinds, done) = check_l(&field(3, &[0, 1]), [1, 1, 1, 2, 3], 4, 1000, 2);
    assert!(done > 200 && wild(&kinds) >= 5);
}

#[test]
fn l_function_4() {
    let (_, kinds, done) = check_l(&field(2, &[1, 1, 1]), [1, 1, 1, 1, 2], 3, 300, 3);
    assert!(done > 50 && wild(&kinds) >= 3);
}

#[test]
fn l_function_5() {
    let (_, _, done) = check_l(&field(5, &[0, 1]), [1, 1, 1, 2, 3], 3, 400, 4);
    assert!(done > 50);
}

#[test]
fn l_function_7() {
    // (-1 isn't a square: split and not split are told apart by the sign too)
    let (_, _, done) = check_l(&field(7, &[0, 1]), [1, 1, 1, 2, 3], 2, 400, 6);
    assert!(done > 50);
}

#[test]
fn l_function_9() {
    let (_, kinds, done) = check_l(&field(3, &[1, 0, 1]), [1, 1, 1, 1, 1], 1, 300, 5);
    assert!(done > 20 && wild(&kinds) >= 1);
}

fn fields() -> Vec<RationalField> {
    vec![field(2, &[0, 1]), field(3, &[0, 1]), field(5, &[0, 1]), field(7, &[0, 1]), field(2, &[1, 1, 1]), field(3, &[1, 0, 1])]
}

fn combine(k: &RationalField, terms: &[(i64, &[&Element])]) -> Element {
    terms.iter().fold(k.polynomial(&[]), |s, (n, xs)| {
        let c = k.polynomial(&[k.constants().from_int(*n)]);
        k.add(&s, &xs.iter().fold(c, |m, x| k.mul(&m, x)))
    })
}

#[test]
fn the_model_and_t_do_not_matter() {
    for (n, k) in fields().iter().enumerate() {
        let mut rng = Rng(40 + n as u64);
        let mut kinds = BTreeSet::new();
        for _ in 0..250 {
            let a = rng.curve(k, [1, 2, 3, 4, 6]);
            let Some(c) = Curve::new(k, &a) else { continue };
            let bad = c.bad(k);
            // 12 divides the degree of the minimal discriminant (F6: it is 12 times a line bundle's)
            assert_eq!(bad.iter().map(|b| b.data.v_disc as usize * b.place.degree()).sum::<usize>() % 12, 0, "{a:?}");
            for b in &bad {
                assert_eq!(b.data, { let mut d = c.reduction_by_tate(k, &b.place); d.rounds = b.data.rounds; d });
                kinds.insert(b.data.kodaira.to_string());
            }
            // x = u^2 X + r, y = u^3 Y + s u^2 X + t0, all in K
            let el = |rng: &mut Rng| loop {
                let (x, y) = (rng.poly(k, 2), rng.poly(k, 1));
                if let Some(e) = k.element(&x, &y) {
                    break e;
                }
            };
            let (r, s, t) = (el(&mut rng), el(&mut rng), el(&mut rng));
            let u = loop {
                let u = el(&mut rng);
                if !u.is_zero() {
                    break k.inv(&u).unwrap();
                }
            };
            let [a1, a2, a3, a4, a6] = &a;
            let b = [
                combine(k, &[(1, &[a1]), (2, &[&s])]),
                combine(k, &[(1, &[a2]), (-1, &[&s, a1]), (3, &[&r]), (-1, &[&s, &s])]),
                combine(k, &[(1, &[a3]), (1, &[&r, a1]), (2, &[&t])]),
                combine(k, &[(1, &[a4]), (-1, &[&s, a3]), (2, &[&r, a2]), (-1, &[&t, a1]), (-1, &[&r, &s, a1]), (3, &[&r, &r]), (-2, &[&s, &t])]),
                combine(k, &[(1, &[a6]), (1, &[&r, a4]), (1, &[&r, &r, a2]), (1, &[&r, &r, &r]), (-1, &[&t, a3]), (-1, &[&t, &t]), (-1, &[&r, &t, a1])]),
            ];
            let mut i = 0;
            let b = b.map(|x| {
                i += 1;
                (0..[1, 2, 3, 4, 6][i - 1]).fold(x, |y, _| k.mul(&y, &u))
            });
            let other = Curve::new(k, &b).expect("the discriminant isn't 0").bad(k);
            assert_eq!(other.iter().map(|x| (&x.place, x.data.kodaira, x.data.f, x.data.c, x.data.split, x.data.v_disc)).collect::<Vec<_>>(),
                bad.iter().map(|x| (&x.place, x.data.kodaira, x.data.f, x.data.c, x.data.split, x.data.v_disc)).collect::<Vec<_>>(), "{a:?} {b:?}");
            // t -> 1/t and t -> t + e: the places move, the data stay
            let e = rng.next() % k.constants().q();
            for (num, den) in [(vec![1], vec![0, 1]), (vec![e, 1], vec![1]), (vec![1, e], vec![0, 1])] {
                let y = k.element(&num, &den).unwrap();
                let m = a.each_ref().map(|x| x.num().iter().rev().fold(k.polynomial(&[]), |v, &c| k.add(&k.mul(&v, &y), &k.polynomial(&[c]))));
                assert_eq!(shape(&Curve::new(k, &m).unwrap().bad(k)), shape(&bad), "{a:?}");
            }
            // the curve with a_i^p is isogenous: the same conductor
            let p = k.constants().p();
            let f = a.each_ref().map(|x| (1..p).fold(x.clone(), |y, _| k.mul(&y, x)));
            let f = Curve::new(k, &f).unwrap().bad(k);
            assert_eq!(f.iter().map(|x| (&x.place, x.data.f)).collect::<Vec<_>>(), bad.iter().map(|x| (&x.place, x.data.f)).collect::<Vec<_>>(), "{a:?}");
        }
        println!("q = {}: {kinds:?}", k.constants().q());
        for kind in ["I1", "II", "III", "IV", "I0*", "IV*", "III*", "II*"] {
            // (in characteristic 2 and 3 not every type is met by chance in 250 curves)
            assert!(k.constants().p() < 5 || kinds.contains(kind) || kind.ends_with('*'), "{kind} wasn't met");
        }
    }
}

/// F5: no smaller D and no smaller n make the model integral.
#[test]
fn the_scaling_is_least() {
    for (n, k) in fields().iter().enumerate() {
        let mut rng = Rng(60 + n as u64);
        let mut scaled = 0;
        for _ in 0..200 {
            let a: [Element; 5] = std::array::from_fn(|_| {
                let den = rng.poly(k, 5);
                k.element(&rng.poly(k, 4), if den.is_empty() { &[1] } else { &den }).unwrap()
            });
            let Some(c) = Curve::new(k, &a) else { continue };
            let r = k.ring();
            for (i, w) in [1usize, 2, 3, 4, 6].into_iter().enumerate() {
                let d = (0..w).fold(a[i].clone(), |y, _| k.mul(&y, &k.polynomial(&c.scale)));
                assert_eq!(d, k.polynomial(&c.model[i]));
                assert!(c.model[i].len() <= w * c.twist + 1);
            }
            for (pi, _) in r.factor(&c.scale) {
                scaled += 1;
                let less = k.polynomial(&r.exact(&c.scale, &pi).unwrap());
                let all = [1usize, 2, 3, 4, 6].into_iter().enumerate().all(|(i, w)| (0..w).fold(a[i].clone(), |y, _| k.mul(&y, &less)).den().len() == 1);
                assert!(!all, "{a:?}");
            }
            if c.twist > 0 {
                assert!(c.model.iter().zip([1, 2, 3, 4, 6]).any(|(x, w)| x.len() > w * (c.twist - 1) + 1), "{a:?}");
            }
        }
        assert!(scaled > 100);
    }
}

#[test]
fn places_split_over_a_larger_field() {
    // F_2 -> F_4: a place of even degree gives two of half the degree, one of odd degree one; f and v(disc) stay
    let (k, l) = (field(2, &[0, 1]), field(2, &[1, 1, 1]));
    let mut rng = Rng(77);
    for _ in 0..300 {
        let a = rng.curve(&k, [1, 2, 3, 4, 6]);
        let Some(c) = Curve::new(&k, &a) else { continue };
        let mut want: Vec<_> = c.bad(&k).iter().flat_map(|b| {
            let d = b.place.degree();
            let one = |d| (d, b.data.kodaira.to_string(), b.data.f, b.data.v_disc);
            if d % 2 == 0 { vec![one(d / 2); 2] } else { vec![one(d)] }
        }).collect();
        // (0 and 1 are the same words in both)
        let mut got: Vec<_> = Curve::new(&l, &a).unwrap().bad(&l).iter().map(|b| (b.place.degree(), b.data.kodaira.to_string(), b.data.f, b.data.v_disc)).collect();
        want.sort();
        got.sort();
        assert_eq!(got, want, "{a:?}");
    }
}

#[test]
fn large_wild_conductors_and_the_batch() {
    // y^2 + xy = x^3 + t^(-n) over F_2(t), n odd: disc = t^(-n), c4 = 1. At infinity a6 has a zero of order n: I_n.
    // At t = 0 j = t^n has a zero, and the reduction is additive and wild.
    let k = field(2, &[0, 1]);
    let one = k.polynomial(&[1]);
    let zero = k.polynomial(&[]);
    let mut curves = vec![];
    for n in (1..60usize).step_by(2) {
        let mut den: Vec<Fq> = vec![0; n];
        den.push(1);
        curves.push([one.clone(), zero.clone(), zero.clone(), zero.clone(), k.element(&[1], &den).unwrap()]);
    }
    curves.push([zero.clone(), zero.clone(), zero.clone(), zero.clone(), one.clone()]);
    let all = bad_reductions(&k, &curves, Some(1));
    for threads in [Some(2), Some(1000), None] {
        assert_eq!(all, bad_reductions(&k, &curves, threads));
    }
    assert_eq!(all.last(), Some(&None));
    let mut most = 0;
    for (n, (a, bad)) in curves.iter().zip(&all).take(30).enumerate() {
        let n = 2 * n as u32 + 1;
        let bad = bad.as_ref().unwrap();
        assert_eq!(*bad, Curve::new(&k, a).unwrap().bad(&k));
        assert_eq!(bad.len(), 2);
        assert_eq!(bad[1].place, Place::Infinite);
        assert_eq!((bad[1].data.kodaira, bad[1].data.f, bad[1].data.split), (Kodaira::I(n), 1, Some(true)));
        assert_eq!((bad[0].data.v_disc + n) % 12, 0);
        most = most.max(bad[0].data.f);
    }
    assert!(most > 25, "the largest exponent met: {most}");
}
