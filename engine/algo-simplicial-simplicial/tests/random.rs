//! Random complexes: homology against a slow version straight from the
//! definitions, and identities between operations.
use simplicial::{Coeff, Complex, Ctx, Limits};
use std::collections::BTreeSet;

struct Rng(u64);
impl Rng {
    fn below(&mut self, n: u64) -> u64 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        (self.0 >> 11) % n
    }
}

fn random(r: &mut Rng, vertices: u64, facets: u64, size: u64) -> Vec<Vec<u32>> {
    (0..r.below(facets + 1))
        .map(|_| {
            let s: BTreeSet<u32> = (0..r.below(size + 1)).map(|_| r.below(vertices) as u32).collect();
            s.into_iter().collect()
        })
        .collect()
}

/// (rank, invariant factors above 1) by the textbook elimination over Z.
fn slow_smith(mut a: Vec<Vec<i128>>) -> (usize, Vec<i128>) {
    let mut d = vec![];
    loop {
        let least = |a: &Vec<Vec<i128>>| {
            let all = a.iter().enumerate().flat_map(|(i, r)| r.iter().enumerate().map(move |(j, x)| (x.abs(), i, j)));
            all.filter(|x| x.0 != 0).min()
        };
        let Some((_, i, j)) = least(&a) else { break };
        let p = a[i][j];
        let mut clean = true;
        for k in (0..a.len()).filter(|&k| k != i) {
            let q = a[k][j] / p;
            for l in 0..a[k].len() {
                a[k][l] -= q * a[i][l];
            }
            clean &= a[k][j] == 0;
        }
        for l in (0..a[i].len()).filter(|&l| l != j) {
            let q = a[i][l] / p;
            for row in a.iter_mut() {
                row[l] -= q * row[j];
            }
            clean &= a[i][l] == 0;
        }
        if !clean {
            continue;
        }
        if let Some(k) = (0..a.len()).find(|&k| a[k].iter().any(|x| x % p != 0)) {
            for l in 0..a[i].len() {
                let x = a[k][l];
                a[i][l] += x;
            }
            continue;
        }
        d.push(p.abs());
        a.remove(i);
        for row in a.iter_mut() {
            row.remove(j);
        }
    }
    (d.len(), d.into_iter().filter(|&x| x > 1).collect())
}

/// Reduced homology from the definitions.
fn slow_homology(facets: &[Vec<u32>]) -> Vec<(u64, Vec<String>)> {
    let mut faces: Vec<BTreeSet<Vec<u32>>> = vec![];
    for f in facets {
        for s in 0u32..1 << f.len() {
            let g: Vec<u32> = (0..f.len()).filter(|i| s >> i & 1 == 1).map(|i| f[i]).collect();
            while faces.len() <= g.len() {
                faces.push(BTreeSet::new());
            }
            faces[g.len()].insert(g);
        }
    }
    let mut maps = vec![(0, vec![])];
    for w in faces.windows(2) {
        let low: Vec<_> = w[0].iter().collect();
        let mut m = vec![vec![0i128; w[1].len()]; low.len()];
        for (j, f) in w[1].iter().enumerate() {
            for i in 0..f.len() {
                let mut g = f.clone();
                g.remove(i);
                m[low.binary_search(&&g).unwrap()][j] = if i % 2 == 0 { 1 } else { -1 };
            }
        }
        maps.push(slow_smith(m));
    }
    maps.push((0, vec![]));
    let group = |i: usize| ((faces[i].len() - maps[i].0 - maps[i + 1].0) as u64, maps[i + 1].1.iter().map(|t| t.to_string()).collect());
    (0..faces.len()).map(group).collect()
}

fn homology(k: &Complex, c: Coeff, ctx: &mut Ctx) -> Vec<(u64, Vec<String>)> {
    let h = k.homology(c, true, ctx).unwrap();
    h.groups.into_iter().map(|g| (g.rank, g.torsion.iter().map(|t| t.to_string()).collect())).collect()
}

#[test]
fn homology_against_the_definition() {
    let (mut r, mut never, mut torsion) = (Rng(1), || false, 0);
    let mut ctx = Ctx::new(Limits::default(), &mut never);
    for case in 0..3000 {
        let mut f = random(&mut r, 3 + case % 7, 14, 5);
        if case % 4 == 0 {
            // triangles in Z/n by their sums, for torsion
            let (n, a, b) = (7 + r.below(4) as u32, r.below(7) as u32, r.below(7) as u32);
            for i in 0..n {
                for j in i + 1..n {
                    f.push(vec![i, j]);
                    f.extend((j + 1..n).filter(|k| [0, a, b].contains(&((i + j + k) % n))).map(|k| vec![i, j, k]));
                }
            }
        }
        let k = Complex::from_facets(&f, &mut ctx).unwrap();
        let want = slow_homology(&f);
        assert_eq!(homology(&k, Coeff::Z, &mut ctx), want, "{f:?}");
        torsion += want.iter().any(|g| !g.1.is_empty()) as u32;
        for p in [2u64, 3, 7, 65_537] {
            let t = |i: usize| want[i].1.iter().filter(|t| t.parse::<u128>().unwrap() % p as u128 == 0).count() as u64;
            let mod_p: Vec<u64> = (0..want.len()).map(|i| want[i].0 + t(i) + if i > 0 { t(i - 1) } else { 0 }).collect();
            let got: Vec<u64> = homology(&k, Coeff::Fp(p), &mut ctx).into_iter().map(|g| g.0).collect();
            assert_eq!(got, mod_p, "p = {p}: {f:?}");
        }
    }
    assert!(torsion > 100, "{torsion}");
}

#[test]
fn identities() {
    let (mut r, mut never) = (Rng(9), || false);
    let c = &mut Ctx::new(Limits::default(), &mut never);
    for _ in 0..1500 {
        let k = Complex::from_facets(&random(&mut r, 7, 8, 4), c).unwrap();
        let l = Complex::from_facets(&random(&mut r, 5, 5, 3), c).unwrap();
        let names: Vec<(u32, u32)> = (0..5).map(|v| (v, 100 - v)).collect();
        let m = l.relabel(&names, c).unwrap();
        // renaming keeps the homology, though it changes every sign
        assert_eq!(homology(&l, Coeff::Z, c), homology(&m, Coeff::Z, c));
        let (ek, em) = (k.euler(true, c).unwrap(), m.euler(true, c).unwrap());
        let j = k.join(&m, c).unwrap();
        assert_eq!(j, m.join(&k, c).unwrap());
        assert_eq!(j.euler(true, c).unwrap(), -ek * em);
        let (p, _) = k.product(&l, c).unwrap();
        assert_eq!(p.euler(false, c).unwrap(), k.euler(false, c).unwrap() * l.euler(false, c).unwrap());
        // a collapse keeps the homology in the degrees that remain
        let s = k.collapse(c).unwrap();
        let (a, b) = (homology(&k, Coeff::Z, c), homology(&s.complex, Coeff::Z, c));
        assert_eq!(a[..b.len()], b[..]);
        assert!(a[b.len()..].iter().all(|g| *g == (0, vec![])));
        // the star is the join of the simplex with its link
        if let Some(f) = k.facets().first().cloned() {
            let s: Vec<u32> = f.iter().copied().filter(|_| r.below(2) == 0).collect();
            let point = Complex::from_facets(std::slice::from_ref(&s), c).unwrap();
            assert_eq!(point.join(&k.link(&s, c).unwrap(), c).unwrap(), k.star(&s, c).unwrap());
        }
    }
}
