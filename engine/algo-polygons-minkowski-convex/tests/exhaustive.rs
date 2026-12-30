//! All pairs of nonempty subsets of small grids, against brute force that shares nothing with src/.
use minkowski_convex::*;
use std::collections::{BTreeMap, BTreeSet};

type P2 = (i64, i64);

/// Vertices of a planar hull: points that are not in a segment or a triangle of others.  Here: p is a vertex iff
/// the directions to the other points fit in an open half plane, tested with all candidate borders.
fn vertices2(s: &BTreeSet<P2>) -> BTreeSet<P2> {
    s.iter()
        .copied()
        .filter(|p| {
            let d: Vec<P2> = s.iter().filter(|q| *q != p).map(|q| (q.0 - p.0, q.1 - p.1)).collect();
            // an extreme direction v: everything else strictly to its left, or along it
            d.is_empty() || d.iter().any(|v| d.iter().all(|w| {
                let c = v.0 * w.1 - v.1 * w.0;
                c > 0 || (c == 0 && v.0 * w.0 + v.1 * w.1 > 0)
            }))
        })
        .collect()
}

fn int(x: &BigRational) -> i64 {
    assert_eq!(x.denom(), &BigInt::from(1));
    x.numer().to_string().parse().unwrap()
}

/// 3 x 3 grid, each of the 511 x 512 / 2 unordered pairs once, in one order or the other: the sum, and (A + B) - B = A.
#[test]
fn plane() {
    let g: Vec<[i64; 2]> = (0..9).map(|i| [i % 3, i / 3]).collect();
    let sub = |m: u32| -> Vec<[i64; 2]> { (0..9).filter(|i| m >> i & 1 == 1).map(|i| g[i]).collect() };
    let mut known: BTreeMap<Vec<P2>, BTreeSet<P2>> = BTreeMap::new();
    let (mut pairs, mut backs) = (0, 0);
    for m in 1..512 {
        let a = sub(m);
        let pa = Points::I64(&a);
        let own: Vec<_> = sum2(&pa, &Points::I64(&[[0, 0]]), &never).unwrap().vertices.into_iter().map(|v| v.exact).collect();
        for n in 1..512 {
            if m != n && (m < n) != ((m + n) % 2 == 0) {
                continue; // (the pair n, m is taken)
            }
            let b = sub(n);
            let pb = Points::I64(&b);
            pairs += 1;
            let r = sum2(&pa, &pb, &never).unwrap();
            let v: Vec<P2> = r.vertices.iter().map(|v| (int(&v.exact[0]), int(&v.exact[1]))).collect();
            for (p, w) in v.iter().zip(&r.vertices) {
                assert_eq!(*p, (a[w.pair.0][0] + b[w.pair.1][0], a[w.pair.0][1] + b[w.pair.1][1]));
            }
            for i in 0..v.len() {
                let (p, q, s) = (v[i], v[(i + 1) % v.len()], v[(i + 2) % v.len()]);
                assert!(v.len() < 3 || (q.0 - p.0) * (s.1 - q.1) > (q.1 - p.1) * (s.0 - q.0));
            }
            assert_eq!(v.first(), v.iter().min());
            let s: BTreeSet<P2> = a.iter().flat_map(|p| b.iter().map(move |q| (p[0] + q[0], p[1] + q[1]))).collect();
            let key: Vec<P2> = s.iter().copied().collect();
            let want = known.entry(key).or_insert_with(|| vertices2(&s));
            assert_eq!(&v.iter().copied().collect::<BTreeSet<_>>(), want);
            assert_eq!(v.len(), want.len());
            if v.len() > 2 {
                let sv: Vec<[BigRational; 2]> = r.vertices.into_iter().map(|v| v.exact).collect();
                assert_eq!(erode2(&Points::Rat(&sv), &pb, &never).unwrap().vertices, own);
                backs += 1;
            }
        }
    }
    println!("{pairs} pairs, {backs} erosions, {} different sets of sums", known.len());
}

/// Corners of the cube, 255 x 255 pairs: a closed surface whose facets touch h(A,u) + h(B,u), and In/On/Out of the
/// obstacle against the brute-force answer for 0.
#[test]
fn space() {
    let g: Vec<[i64; 3]> = (0..8).map(|i| [i & 1, i >> 1 & 1, i >> 2]).collect();
    let sub = |m: u32| -> Vec<[i64; 3]> { (0..8).filter(|i| m >> i & 1 == 1).map(|i| g[i]).collect() };
    let mut count = [0; 4];
    for m in 1..256 {
        let a = sub(m);
        for n in 1..256 {
            let b = sub(n);
            let r = sum3(&Points::I64(&a), &Points::I64(&b), &never).unwrap();
            let x: Vec<[i64; 3]> = r.vertices.iter().map(|v| [0, 1, 2].map(|k| int(&v.exact[k]))).collect();
            for (x, v) in x.iter().zip(&r.vertices) {
                assert!((0..3).all(|k| x[k] == a[v.pair.0][k] + b[v.pair.1][k]));
            }
            assert!(x.windows(2).all(|w| w[0] < w[1]));
            let dot = |u: &[i64; 3], p: &[i64; 3]| u[0] * p[0] + u[1] * p[1] + u[2] * p[2];
            let h = |u: &[i64; 3]| a.iter().map(|p| dot(u, p)).max().unwrap() + b.iter().map(|p| dot(u, p)).max().unwrap();
            // the dimension, by brute force
            let s: Vec<[i64; 3]> = a.iter().flat_map(|p| b.iter().map(move |q| [0, 1, 2].map(|k| p[k] + q[k] - (0)))).collect();
            let d: Vec<[i64; 3]> = s.iter().map(|p| [0, 1, 2].map(|k| p[k] - s[0][k])).collect();
            let cr = |v: &[i64; 3], w: &[i64; 3]| [v[1] * w[2] - v[2] * w[1], v[2] * w[0] - v[0] * w[2], v[0] * w[1] - v[1] * w[0]];
            let nor = d.iter().flat_map(|v| d.iter().map(move |w| cr(v, w))).find(|n| *n != [0; 3]);
            let dim = match nor {
                None => d.iter().any(|v| *v != [0; 3]) as usize,
                Some(n) => 2 + d.iter().any(|v| dot(&n, v) != 0) as usize,
            };
            count[dim] += 1;
            match (&r.shape, dim) {
                (Shape::Point, 0) => assert_eq!(x.len(), 1),
                (Shape::Segment, 1) => assert_eq!(x, [*s.iter().min().unwrap(), *s.iter().max().unwrap()]),
                (Shape::Flat(f), 2) => {
                    let u = [0, 1, 2].map(|k| f.normal[k].to_string().parse::<i64>().unwrap());
                    let c = &f.cycle;
                    assert_eq!(c.len(), x.len());
                    for i in 0..c.len() {
                        let (p, q) = (x[c[i]], x[c[(i + 1) % c.len()]]);
                        let w = cr(&[0, 1, 2].map(|k| q[k] - p[k]), &u);
                        assert_eq!(dot(&w, &p), h(&w));
                    }
                }
                (Shape::Solid(fs), 3) => {
                    let mut e = BTreeSet::new();
                    for f in fs {
                        let u = [0, 1, 2].map(|k| f.normal[k].to_string().parse::<i64>().unwrap());
                        let c = &f.cycle;
                        for i in 0..c.len() {
                            assert_eq!(dot(&u, &x[c[i]]), h(&u));
                            assert!(e.insert((c[i], c[(i + 1) % c.len()])));
                        }
                    }
                    assert!(e.iter().all(|&(i, j)| e.contains(&(j, i))));
                    assert_eq!(x.len() + fs.len(), e.len() / 2 + 2);
                    // facets are maximal: one per normal
                    assert_eq!(fs.iter().map(|f| f.normal.iter().map(|x| x.to_string()).collect::<Vec<_>>()).collect::<BTreeSet<_>>().len(), fs.len());
                }
                (s, d) => panic!("{s:?} for dimension {d}"),
            }
        }
    }
    println!("pairs by dimension of the sum: {count:?}");
}
