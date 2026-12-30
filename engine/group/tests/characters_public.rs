// rewritten from public sources: Holt, Eick and O'Brien, chapters 4 and 7,
// Dixon (1967), pp. 446–450, Sage 10.10 printed answers.
use num_integer::Integer;
use num_traits::ToPrimitive;
use sagebrush_group::{
    characters::{stabilizing, Classes},
    named::*,
    Group, Perm, Rng,
};
use std::collections::HashSet;

#[test]
fn large_classes() {
    for (g, count) in [
        (symmetric(12).unwrap(), 77),
        (alternating(13).unwrap(), 55),
        (mathieu(24).unwrap(), 26),
        (pl2(199, false).unwrap(), 102),
    ] {
        let now = std::time::Instant::now();
        let classes = Classes::new(&g, false).unwrap();
        let summary = classes.summary();
        eprintln!(
            "degree {}: {} classes in {:?}",
            g.n,
            summary.len(),
            now.elapsed()
        );
        if count != 0 {
            assert_eq!(summary.len(), count)
        }
        assert_eq!(
            summary
                .iter()
                .map(|(_, s)| s.to_u64().unwrap())
                .sum::<u64>(),
            g.order().to_u64().unwrap()
        );
        let h = Group::new(g.n, vec![g.gens[0].clone()]).unwrap();
        for normal in [false, true] {
            let now = std::time::Instant::now();
            let k = Group::new(g.n, stabilizing(&g, &h, normal).unwrap()).unwrap();
            eprintln!(
                "normalize={normal} order {} in {:?}",
                k.order(),
                now.elapsed()
            );
            assert!(k.is_normal(&h));
            if !normal {
                assert_eq!(
                    k.order().to_u64().unwrap()
                        * summary[classes.locate(&g.gens[0]).unwrap()]
                            .1
                            .to_u64()
                            .unwrap(),
                    g.order().to_u64().unwrap()
                )
            }
        }
    }
}

// Sum over primitive roots using inclusion-exclusion on the exponent.
// The normalized trace of zeta_m^j is c_m(j) / phi(m).
fn ramanujan(m: usize, j: usize) -> i64 {
    (1..=m)
        .filter(|d| m % d == 0 && j % d == 0)
        .map(|d| {
            let mut u = m / d;
            let mut sign = 1;
            let mut p = 2;
            while p <= u {
                if u % p == 0 {
                    u /= p;
                    if u % p == 0 {
                        return 0;
                    }
                    sign = -sign;
                }
                p += 1;
            }
            sign * d as i64
        })
        .sum()
}

fn verify_tensor(rows: &[Vec<Vec<u64>>], sizes: &[u64], rng: &mut Rng) {
    let a = &rows[rng.below(rows.len())];
    let b = &rows[rng.below(rows.len())];
    let scale = a.iter().fold(1i64, |u, x| u.lcm(&ramanujan(x.len(), 0)));
    let order = sizes.iter().sum::<u64>() as i64;
    let mut degree = 0;
    for c in rows {
        let mut sum = 0i64;
        for (i, &size) in sizes.iter().enumerate() {
            let m = a[i].len();
            let mut coeff = vec![0i64; m];
            for (j, &v) in a[i].iter().enumerate().filter(|(_, v)| **v != 0) {
                for (k, &w) in b[i].iter().enumerate().filter(|(_, w)| **w != 0) {
                    for (l, &u) in c[i].iter().enumerate().filter(|(_, u)| **u != 0) {
                        coeff[(j + k + m - l) % m] += (v * w * u) as i64;
                    }
                }
            }
            let tr = coeff
                .iter()
                .enumerate()
                .map(|(j, &v)| v * ramanujan(m, j))
                .sum::<i64>();
            sum += size as i64 * tr * (scale / ramanujan(m, 0));
        }
        assert!(sum >= 0);
        assert_eq!(sum % (order * scale), 0);
        degree += sum / (order * scale) * c[0][0] as i64;
    }
    assert_eq!(degree, (a[0][0] * b[0][0]) as i64);
}

// The spectra on every class, from those on the cyclic subgroups. Two
// entries of `cyclic` that reach one class must give the same.
fn spectra(classes: &Classes) -> Vec<Vec<Vec<u64>>> {
    let k = classes.summary().len();
    let table = classes.characters().unwrap();
    table
        .rows
        .iter()
        .map(|row| {
            let mut out = vec![vec![]; k];
            for ((_, map), counts) in table.cyclic.iter().zip(row) {
                assert_eq!(map.len(), counts.len());
                for (t, &j) in map.iter().enumerate() {
                    let m = map.len() / t.gcd(&map.len());
                    let mut v = vec![0; m];
                    for (a, x) in counts.iter().enumerate() {
                        v[a * t % map.len() * m / map.len()] += x;
                    }
                    assert!(out[j].is_empty() || out[j] == v);
                    out[j] = v;
                }
            }
            out
        })
        .collect()
}

// The work is counted in lookups of an element among the classes. The
// element orders give the power maps, and a class matrix takes about as
// many as its class has elements, not that times the number of classes.
#[test]
fn table_work() {
    for (g, count, smallest) in [
        (pl2(47, false).unwrap(), 26, 1081),
        (mathieu(22).unwrap(), 12, 1155),
        (mathieu(24).unwrap(), 26, 11385),
        (pl2(31, true).unwrap(), 33, 465),
        (dihedral(300).unwrap(), 153, 2),
    ] {
        let now = std::time::Instant::now();
        let classes = Classes::new(&g, false).unwrap();
        let sizes: Vec<_> = classes
            .summary()
            .iter()
            .map(|(_, s)| s.to_u64().unwrap())
            .collect();
        assert_eq!(sizes.len(), count);
        assert_eq!(sizes[1..].iter().filter(|&&s| s > 1).min(), Some(&smallest));
        let found = now.elapsed();
        let before = classes.lookups();
        let rows = spectra(&classes);
        let work = classes.lookups() - before;
        eprintln!(
            "degree {}: {count} classes in {found:?}, {work} lookups, {:?}",
            g.n,
            now.elapsed()
        );
        assert_eq!(rows.len(), count);
        verify_tensor(&rows, &sizes, &mut Rng::new(7));
        assert!(work <= 6 * smallest + 40 * count as u64, "{work} lookups");
    }
}

#[test]
fn random_groups() {
    let mut rng = Rng::new(3301);
    let mut enumerated = 0;
    for i in 0..300 {
        let n = 1 + i % 12;
        // Random cycles, independent blocks, or overlapping supports.
        let mut gens = vec![];
        let block = if i % 5 == 0 { n } else { 2 + rng.below(5) };
        let mut points: Vec<_> = (0..n as u32).collect();
        for j in 1..n {
            points.swap(j, rng.below(j + 1))
        }
        for _ in 0..1 + rng.below(3) {
            let mut x = Perm::identity(n);
            for part in points.chunks(block) {
                for j in 1..part.len() {
                    x.0.swap(part[j] as usize, part[rng.below(j + 1)] as usize);
                }
            }
            gens.push(x);
            if block == n && n > 8 {
                break;
            }
        }
        let g = Group::new(n, gens).unwrap();
        let classes = Classes::new(&g, false).unwrap();
        let summary = classes.summary();
        let sizes: Vec<_> = summary.iter().map(|(_, s)| s.to_u64().unwrap()).collect();
        assert_eq!(sizes.iter().sum::<u64>(), g.order().to_u64().unwrap());
        let mut other: Vec<_> = g.gens.iter().rev().map(Perm::inv).collect();
        other.push(g.random(&mut rng));
        let alt = Group::new(n, other).unwrap();
        assert_eq!(summary, Classes::new(&alt, false).unwrap().summary());
        let mut sub = vec![g.random(&mut rng)];
        if i % 2 == 0 {
            sub.push(g.random(&mut rng))
        }
        let h = Group::new(n, sub).unwrap();
        for normalize in [false, true] {
            let k = Group::new(n, stabilizing(&g, &h, normalize).unwrap()).unwrap();
            let ok = |p: &Perm| {
                h.gens.iter().all(|x| {
                    if normalize {
                        h.contains(&x.conj(p))
                    } else {
                        x.mul(p) == p.mul(x)
                    }
                })
            };
            assert!(g.contains_group(&k) && k.gens.iter().all(ok));
            if let Some(elements) = g.elements(20_000) {
                assert_eq!(
                    elements.iter().filter(|t| ok(t)).count() as u64,
                    k.order().to_u64().unwrap(),
                    "case {i} normal {normalize} gens {:?} sub {:?} output {:?}",
                    g.gens,
                    h.gens,
                    k.gens
                );
                if !normalize {
                    enumerated += 1;
                    let mut seen = HashSet::new();
                    for (j, (r, s)) in summary.iter().enumerate() {
                        let r = Perm((*r).clone());
                        let orbit = classes.orbit(&r).unwrap();
                        assert_eq!(orbit.len() as u64, s.to_u64().unwrap());
                        assert_eq!(orbit.iter().min(), Some(&r));
                        assert!(j == 0 || summary[j - 1].0 < &r.0);
                        assert_eq!(classes.locate(&r).unwrap(), j);
                        for x in orbit {
                            assert!(seen.insert(x))
                        }
                    }
                    assert!(elements.iter().all(|t| seen.contains(t)));
                }
            }
        }
        let rows = spectra(&classes);
        assert_eq!(rows.len(), sizes.len());
        verify_tensor(&rows, &sizes, &mut rng);
    }
    eprintln!("300 random groups, {enumerated} enumerated");
}

#[test]
fn cyclic_and_split() {
    for g in [
        cyclic(3).unwrap(),
        alternating(5).unwrap(),
        dihedral(4).unwrap(),
    ] {
        let c = Classes::new(&g, false).unwrap();
        for (i, (r, s)) in c.summary().iter().enumerate() {
            let orbit = c.orbit(&Perm((*r).clone())).unwrap();
            assert_eq!(orbit.len() as u64, s.to_u64().unwrap());
            for x in orbit {
                assert_eq!(c.locate(&x).unwrap(), i)
            }
        }
        assert_eq!(c.characters().unwrap().rows.len(), c.summary().len());
    }
}

#[test]
fn large_class_sizes() {
    let g = symmetric(22).unwrap();
    let c = Classes::new(&g, true).unwrap();
    let summary = c.summary();
    assert!(summary.iter().any(|(_, s)| s.to_u64().is_none()));
    assert_eq!(
        summary
            .iter()
            .fold(sagebrush_bigint::BigInt::from(0), |sum, (_, s)| sum + *s),
        g.order()
    );
}
