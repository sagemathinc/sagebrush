//! Sylow subgroups and series: every answer is checked by its definition,
//! small groups against a list of all their elements.
use num_traits::One;
use sagebrush_bigint::BigInt;
use sagebrush_group::named::*;
use sagebrush_group::series::*;
use sagebrush_group::sylow::sylow;
use sagebrush_group::{Group, Perm, Rng};

fn b(k: u64) -> BigInt {
    BigInt::from(k)
}

fn part(m: &BigInt, p: u64) -> BigInt {
    let (mut q, p) = (BigInt::one(), b(p));
    while m % (&q * &p) == b(0) {
        q *= &p;
    }
    q
}

/// The direct product, the factors on points of their own.
fn product(gs: &[Group]) -> Group {
    let n = gs.iter().map(|g| g.n).sum();
    let (mut gens, mut at) = (vec![], 0);
    for g in gs {
        for x in &g.gens {
            let mut im: Vec<u32> = (0..n as u32).collect();
            for i in 0..g.n {
                im[at + i] = x.image(i as u32) + at as u32;
            }
            gens.push(Perm(im));
        }
        at += g.n;
    }
    Group::new(n, gens).unwrap()
}

/// a wr h, h acting on h.n copies of a's points.
fn wreath(a: &Group, h: &Group) -> Group {
    let (n, m) = (a.n, h.n);
    let mut gens = vec![];
    for x in &a.gens {
        gens.push(Perm((0..n * m).map(|i| if i < n { x.image(i as u32) } else { i as u32 }).collect()));
    }
    for y in &h.gens {
        gens.push(Perm((0..n * m).map(|i| y.image((i / n) as u32) * n as u32 + (i % n) as u32).collect()));
    }
    Group::new(n * m, gens).unwrap()
}

fn random_perm(n: usize, rng: &mut Rng) -> Perm {
    let mut v: Vec<u32> = (0..n as u32).collect();
    for i in (1..n).rev() {
        v.swap(i, rng.below(i + 1));
    }
    // (often a power, so that the groups aren't nearly all symmetric)
    let p = Perm(v);
    let k = 1 + rng.below(4);
    p.pow(k as i64)
}

fn check_sylow(g: &Group, name: &str) {
    let order = g.order();
    for p in 2..=(g.n as u64 + 1) {
        if !is_prime(p) {
            continue;
        }
        let s = sylow(g, p).unwrap();
        assert_eq!(s.order(), part(&order, p), "{name}, p = {p}");
        assert!(g.contains_group(&s), "{name}, p = {p}");
    }
}

fn check_composition(g: &Group, name: &str) -> Vec<String> {
    let c = composition(g).unwrap();
    assert_eq!(c[0].order(), g.order(), "{name}");
    assert!(c[c.len() - 1].order().is_one(), "{name}");
    let mut factors = vec![];
    for w in c.windows(2) {
        assert!(w[0].contains_group(&w[1]) && w[0].is_normal(&w[1]) && w[0].order() > w[1].order(), "{name}");
        factors.push(w[0].order() / w[1].order());
    }
    factors.sort();
    factors.iter().map(BigInt::to_string).collect()
}

fn groups() -> Vec<(&'static str, Group)> {
    let (s, a) = (|n| symmetric(n).unwrap(), |n| alternating(n).unwrap());
    vec![
        ("S4", s(4)),
        ("S9", s(9)),
        ("S13", s(13)),
        ("A8", a(8)),
        ("A12", a(12)),
        ("D12", dihedral(12).unwrap()),
        ("M11", mathieu(11).unwrap()),
        ("M12", mathieu(12).unwrap()),
        ("M22", mathieu(22).unwrap()),
        ("M23", mathieu(23).unwrap()),
        ("M24", mathieu(24).unwrap()),
        ("PGL(2,23)", pl2(23, true).unwrap()),
        ("PSL(2,31)", pl2(31, false).unwrap()),
        ("AGL(1,31)", agl1(31).unwrap()),
        ("A5 wr S4", wreath(&a(5), &s(4))),
        ("S4 wr S3", wreath(&s(4), &s(3))),
        ("C3 wr C3 wr C3", wreath(&wreath(&cyclic(3).unwrap(), &cyclic(3).unwrap()), &cyclic(3).unwrap())),
        ("C7 wr C7", wreath(&cyclic(7).unwrap(), &cyclic(7).unwrap())),
        ("S5 x M11 x C6", product(&[s(5), mathieu(11).unwrap(), cyclic(6).unwrap()])),
    ]
}

#[test]
fn sylow_orders() {
    for (name, g) in groups() {
        check_sylow(&g, name);
    }
}

/// Every degree, so every digit and carry of the degree in base p.
#[test]
fn sylow_of_natural_groups() {
    for n in 2..=34 {
        check_sylow(&symmetric(n).unwrap(), "S");
        if n > 2 {
            check_sylow(&alternating(n).unwrap(), "A");
        }
    }
}

#[test]
fn sylow_of_random_groups() {
    let mut rng = Rng::new(7);
    for k in 0..150 {
        let n = 5 + rng.below(9);
        let gens = (0..1 + rng.below(3)).map(|_| random_perm(n, &mut rng)).collect();
        check_sylow(&Group::new(n, gens).unwrap(), &format!("random {k}"));
    }
}

#[test]
fn composition_factors() {
    let want = |name: &str| match name {
        "S4" => "2 2 2 3",
        "S9" => "2 181440",
        "S13" => "2 3113510400",
        "A8" => "20160",
        "A12" => "239500800",
        "D12" => "2 2 2 3",
        "M11" => "7920",
        "M12" => "95040",
        "M22" => "443520",
        "M23" => "10200960",
        "M24" => "244823040",
        "PGL(2,23)" => "2 6072",
        "PSL(2,31)" => "14880",
        "AGL(1,31)" => "2 3 5 31",
        "A5 wr S4" => "2 2 2 3 60 60 60 60",
        "S4 wr S3" => "2 2 2 2 2 2 2 2 2 2 3 3 3 3",
        "C3 wr C3 wr C3" => "3 3 3 3 3 3 3 3 3 3 3 3 3",
        "C7 wr C7" => "7 7 7 7 7 7 7 7",
        "S5 x M11 x C6" => "2 2 3 60 7920",
        _ => unreachable!(),
    };
    for (name, g) in groups() {
        assert_eq!(check_composition(&g, name).join(" "), want(name), "{name}");
    }
}

/// G/Z(i) has the centre Z(i+1)/Z(i), and the like, on lists of elements.
#[test]
fn series_against_all_elements() {
    let mut rng = Rng::new(11);
    let mut todo: Vec<Group> = [8usize, 12, 16].iter().map(|&n| dihedral(n).unwrap()).collect();
    todo.push(wreath(&dihedral(4).unwrap(), &cyclic(2).unwrap()));
    todo.push(product(&[dihedral(4).unwrap(), symmetric(3).unwrap()]));
    todo.push(wreath(&cyclic(3).unwrap(), &cyclic(3).unwrap()));
    todo.push(product(&[dihedral(8).unwrap(), wreath(&cyclic(3).unwrap(), &cyclic(3).unwrap())]));
    while todo.len() < 70 {
        let n = 4 + rng.below(4);
        let g = Group::new(n, (0..1 + rng.below(3)).map(|_| random_perm(n, &mut rng)).collect()).unwrap();
        if g.order() < b(400) {
            todo.push(g);
        }
    }
    for g in &todo {
        let all = g.elements(4000).unwrap();
        let lower = lower_central(g).unwrap();
        for w in lower.windows(2) {
            let cs = w[0].elements(4000).unwrap().iter().flat_map(|x| g.gens.iter().map(|y| x.comm(y)).collect::<Vec<_>>()).collect::<Vec<_>>();
            assert_eq!(g.normal_closure(&cs).unwrap().order(), w[1].order());
        }
        let mut upper = upper_central(g).unwrap();
        upper.reverse();
        assert!(upper[0].order().is_one());
        for (i, z) in upper.iter().enumerate() {
            let next = all.iter().filter(|x| g.gens.iter().all(|s| z.contains(&x.comm(s)))).count();
            let after = upper.get(i + 1).unwrap_or(z);
            assert_eq!(after.order(), b(next as u64));
        }
        assert_eq!(lower[lower.len() - 1].order().is_one(), upper[upper.len() - 1].order() == g.order());
        // every normal closure, one by one
        let normal: Vec<Group> = all.iter().map(|x| g.normal_closure(&[x.clone()]).unwrap()).collect();
        let largest = |has: &dyn Fn(&Group) -> bool| {
            let gens = normal.iter().filter(|h| has(h)).flat_map(|h| h.gens.clone()).collect();
            Group::new(g.n, gens).unwrap().order()
        };
        assert_eq!(solvable_radical(g).unwrap().order(), largest(&|h| h.is_solvable().unwrap()));
        let minimal = minimal_normal(g).unwrap();
        for h in &minimal {
            assert!(g.is_normal(h) && !h.order().is_one());
            assert!(h.elements(4000).unwrap().iter().all(|x| x.is_identity() || g.normal_closure(&[x.clone()]).unwrap().order() == h.order()));
        }
        assert!(normal.iter().all(|h| h.order().is_one() || minimal.iter().any(|m| h.contains_group(m))));
        let c = chief(g).unwrap();
        assert!(c[0].order() == g.order() && c[c.len() - 1].order().is_one());
        for w in c.windows(2) {
            assert!(g.is_normal(&w[1]) && w[0].contains_group(&w[1]) && w[0].order() > w[1].order());
            for x in w[0].elements(4000).unwrap().iter().filter(|x| !w[1].contains(x)) {
                let gens = w[1].gens.iter().cloned().chain(g.normal_closure(&[x.clone()]).unwrap().gens).collect();
                assert_eq!(Group::new(g.n, gens).unwrap().order(), w[0].order());
            }
        }
        check_composition(g, "random");
    }
}

#[test]
fn trivial_groups() {
    for g in [Group::trivial(0), Group::trivial(3), Group::new(4, vec![Perm::identity(4)]).unwrap()] {
        assert!(sylow(&g, 2).unwrap().order().is_one());
        assert_eq!(composition(&g).unwrap().len(), 1);
        assert_eq!(chief(&g).unwrap().len(), 1);
        assert_eq!(upper_central(&g).unwrap().len(), 1);
        assert_eq!(lower_central(&g).unwrap().len(), 1);
        assert!(minimal_normal(&g).unwrap().is_empty());
    }
}
