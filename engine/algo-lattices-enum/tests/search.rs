//! The search against a brute-force one that shares nothing with it: every x of a box that provably holds the answer
//! (|x_i|^2 <= B (G^-1)_ii, by Cauchy and Schwarz), G^-1 by Laplace's expansion.  And against theta series known in
//! closed form.  All forms are made here, by a generator with a fixed seed.

use lattice_enum::{Error, Form, Found, Host};
use sagebrush_bigint::BigInt;

struct Random(u64);

impl Random {
    fn below(&mut self, n: u64) -> i128 {
        // (splitmix64)
        self.0 = self.0.wrapping_add(0x9e37_79b9_7f4a_7c15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
        ((z ^ (z >> 31)) % n) as i128
    }
    fn within(&mut self, r: i128) -> i128 {
        self.below(2 * r as u64 + 1) - r
    }
}

type Rows = Vec<Vec<i128>>;

fn det(a: &Rows) -> i128 {
    if a.is_empty() {
        return 1;
    }
    (0..a.len()).map(|j| if j % 2 == 0 { a[0][j] } else { -a[0][j] } * det(&without(a, 0, j))).sum()
}

fn without(a: &Rows, i: usize, j: usize) -> Rows {
    let keep = |r: &Vec<i128>| r.iter().enumerate().filter(|(k, _)| *k != j).map(|(_, x)| *x).collect();
    a.iter().enumerate().filter(|(k, _)| *k != i).map(|(_, r)| keep(r)).collect()
}

fn times(a: &Rows, b: &Rows) -> Rows {
    a.iter().map(|r| (0..b[0].len()).map(|j| r.iter().zip(b).map(|(x, s)| x * s[j]).sum()).collect()).collect()
}

fn transposed(a: &Rows) -> Rows {
    (0..a[0].len()).map(|j| a.iter().map(|r| r[j]).collect()).collect()
}

fn value(g: &Rows, x: &[i128]) -> i128 {
    (0..x.len()).map(|i| (0..x.len()).map(|j| g[i][j] * x[i] * x[j]).sum::<i128>()).sum()
}

fn definite(random: &mut Random, n: usize, size: i128) -> Rows {
    loop {
        let a: Rows = (0..n).map(|_| (0..n).map(|_| random.within(size)).collect()).collect();
        let mut g = times(&transposed(&a), &a);
        for (i, row) in g.iter_mut().enumerate() {
            row[i] += random.below(2);
        }
        if (1..=n).all(|k| det(&g[..k].iter().map(|r| r[..k].to_vec()).collect()) > 0) {
            return g;
        }
    }
}

fn unimodular(random: &mut Random, n: usize, steps: usize, size: i128) -> Rows {
    let mut u: Rows = (0..n).map(|i| (0..n).map(|j| i128::from(i == j)).collect()).collect();
    for _ in 0..steps {
        let (i, j, c) = (random.below(n as u64) as usize, random.below(n as u64) as usize, random.within(size));
        if i != j {
            let row = u[j].clone();
            u[i].iter_mut().zip(row).for_each(|(x, y)| *x += c * y);
        }
    }
    u
}

/// All x with (m x - t)^T G (m x - t) <= bound, with that value, by value and then by entries.
fn box_search(g: &Rows, bound: i128, m: i128, t: &[i128]) -> Vec<(i128, Vec<i128>)> {
    let (n, d) = (g.len(), det(g));
    let ranges: Vec<Vec<i128>> = (0..n)
        .map(|i| {
            let most = bound * det(&without(g, i, i));
            let ok = |x: i128| (m * x - t[i]).pow(2) * d <= most;
            let at = t[i].div_euclid(m);
            // (what is allowed is an interval around t_i / m)
            let mut r: Vec<i128> = (0..).map(|k| at - k).take_while(|&x| ok(x) || x == at).filter(|&x| ok(x)).collect();
            r.extend((1..).map(|k| at + k).take_while(|&x| ok(x)));
            r
        })
        .collect();
    let mut all = vec![vec![]];
    for r in &ranges {
        all = all.iter().flat_map(|x: &Vec<i128>| r.iter().map(move |&a| [x.clone(), vec![a]].concat())).collect();
    }
    let mut found: Vec<_> = all
        .into_iter()
        .map(|x| (value(g, &x.iter().zip(t).map(|(a, b)| m * a - b).collect::<Vec<_>>()), x))
        .filter(|(q, _)| *q <= bound)
        .collect();
    found.sort();
    found
}

fn flat(a: &Rows) -> Vec<BigInt> {
    a.iter().flatten().map(|&x| BigInt::from(x)).collect()
}

fn rows(n: usize, f: &Found) -> Vec<(i128, Vec<i128>)> {
    let int = |x: &BigInt| i128::try_from(x).unwrap();
    match f {
        Found::Doubles { vectors, values } => {
            values.iter().enumerate().map(|(i, q)| (*q as i128, vectors[i * n..(i + 1) * n].iter().map(|x| *x as i128).collect())).collect()
        }
        Found::Big { vectors, values } => {
            values.iter().enumerate().map(|(i, q)| (int(q), vectors[i * n..(i + 1) * n].iter().map(int).collect())).collect()
        }
    }
}

fn host<R>(f: impl FnOnce(&mut Host) -> R) -> R {
    f(&mut Host { stop: &mut || false, room: &mut |_| true })
}

fn first_positive(x: &[i128]) -> bool {
    x.iter().find(|a| **a != 0).is_some_and(|a| *a > 0)
}

fn big(x: i128) -> BigInt {
    BigInt::from(x)
}

#[test]
fn against_the_box() {
    let mut random = Random(29);
    for round in 0..1500 {
        let n = 1 + round % 4;
        let g = definite(&mut random, n, if n < 4 { 4 } else { 2 });
        let largest = (0..n).map(|i| g[i][i]).max().unwrap();
        let bound = random.below(2 * largest as u64 + 2);
        let low = random.below(bound as u64 + 2);
        let u = unimodular(&mut random, n, 5, 2);
        let zero = vec![0; n];
        for change in [None, Some(flat(&u))] {
            let form = Form::new(n, &flat(&g), change.as_deref()).unwrap();
            let all = box_search(&g, bound, 1, &zero);
            let expected: Vec<_> = all.iter().filter(|(q, x)| *q >= low && first_positive(x)).cloned().collect();
            assert_eq!(rows(n, &host(|h| form.short(&big(low), &big(bound), h)).unwrap()), expected, "{g:?} {low} {bound}");
            let mut counts = vec![0u64; bound as usize + 1];
            all.iter().for_each(|(q, _)| counts[*q as usize] += 1);
            assert_eq!(host(|h| form.theta(bound as usize, h)).unwrap(), counts, "{g:?}");
            let one = rows(n, &host(|h| form.represent(&big(bound), h)).unwrap());
            assert_eq!(one.is_empty(), counts[bound as usize] == 0, "{g:?} {bound}");
            assert!(one.iter().all(|(q, x)| *q == bound && value(&g, x) == bound));
            let mut least: Vec<_> = box_search(&g, largest, 1, &zero).into_iter().filter(|(_, x)| first_positive(x)).collect();
            let q = least[0].0;
            least.retain(|v| v.0 == q);
            assert_eq!(rows(n, &host(|h| form.minimum(h)).unwrap()), least, "{g:?}");
        }
    }
}

#[test]
fn closest_against_the_box() {
    let mut random = Random(31);
    for round in 0..1500 {
        let n = 1 + round % 3;
        let g = definite(&mut random, n, 3);
        let m = 1 + random.below(6);
        let t: Vec<i128> = (0..n).map(|_| random.within(20)).collect();
        // (some x: each coordinate rounded)
        let x: Vec<i128> = t.iter().map(|a| (2 * a + m).div_euclid(2 * m)).collect();
        let some = value(&g, &x.iter().zip(&t).map(|(a, b)| m * a - b).collect::<Vec<_>>());
        let mut expected = box_search(&g, some, m, &t);
        let q = expected[0].0;
        expected.retain(|v| v.0 == q);
        let u = unimodular(&mut random, n, 4, 2);
        let targets: Vec<BigInt> = t.iter().map(|&a| big(a)).collect();
        for change in [None, Some(flat(&u))] {
            let form = Form::new(n, &flat(&g), change.as_deref()).unwrap();
            assert_eq!(rows(n, &host(|h| form.closest(&big(m), &targets, h)).unwrap()), expected, "{g:?} {t:?}/{m}");
        }
    }
}

fn bigs(f: Found) -> (Vec<BigInt>, Vec<BigInt>) {
    match f {
        Found::Doubles { vectors, values } => {
            // (a double is only given where it is the integer itself)
            assert!(vectors.iter().chain(&values).all(|x| x.abs() <= 9007199254740992.0));
            let int = |v: Vec<f64>| v.into_iter().map(|x| big(x as i128)).collect();
            (int(vectors), int(values))
        }
        Found::Big { vectors, values } => (vectors, values),
    }
}

/// Q scaled by c has the same vectors, and so has a target moved by a lattice vector.  The scales go from what a double
/// holds past 128 bits, so that products, sums and results overflow at every place where they can.
#[test]
fn big_numbers() {
    let mut random = Random(37);
    for round in 0..2000 {
        let n = 1 + round % 4;
        let g = definite(&mut random, n, 3);
        let bound = 2 * g[0][0];
        let form = Form::new(n, &flat(&g), None).unwrap();
        let scale = BigInt::from(2u32).pow(round as u32 % 140) + big(random.below(2));
        let huge = Form::new(n, &flat(&g).iter().map(|x| x * &scale).collect::<Vec<_>>(), None).unwrap();
        let small = rows(n, &host(|h| form.short(&big(1), &big(bound), h)).unwrap());
        let (vectors, values) = bigs(host(|h| huge.short(&big(1), &(big(bound) * &scale), h)).unwrap());
        assert_eq!(values, small.iter().map(|(q, _)| big(*q) * &scale).collect::<Vec<_>>(), "{g:?} {scale}");
        assert_eq!(vectors, small.iter().flat_map(|(_, x)| x.iter().map(|&a| big(a))).collect::<Vec<_>>(), "{g:?} {scale}");
        let (m, t) = (big(3), (0..n).map(|_| big(random.within(9))).collect::<Vec<_>>());
        let far: Vec<BigInt> = t.iter().map(|a| a + &m * &scale).collect();
        let near = rows(n, &host(|h| form.closest(&m, &t, h)).unwrap());
        for (f, c) in [(&form, BigInt::from(1)), (&huge, scale.clone())] {
            let (vectors, values) = bigs(host(|h| f.closest(&m, &far, h)).unwrap());
            assert_eq!(values, near.iter().map(|(q, _)| big(*q) * &c).collect::<Vec<_>>(), "{g:?} {scale}");
            assert_eq!(vectors, near.iter().flat_map(|(_, x)| x.iter().map(|&a| big(a) + &scale)).collect::<Vec<_>>(), "{g:?} {scale}");
        }
    }
}

fn divisors(k: usize, power: u32, skip: usize) -> u64 {
    (1..=k).filter(|d| k % d == 0 && (skip == 0 || d % skip != 0)).map(|d| (d as u64).pow(power)).sum()
}

fn dynkin(n: usize, edges: &[(usize, usize)]) -> Rows {
    let mut g: Rows = (0..n).map(|i| (0..n).map(|j| if i == j { 2 } else { 0 }).collect()).collect();
    for &(i, j) in edges {
        g[i][j] = -1;
        g[j][i] = -1;
    }
    g
}

/// Jacobi: x^2 + y^2 + z^2 + w^2 = k has 8 sigma(k) solutions, divisors divisible by 4 left out.  E8: 240 sigma_3(k) of
/// value 2k (its theta series is the Eisenstein series of weight 4).  D4: 24 times the sum of k's odd divisors.  Each
/// also in a basis that nobody would choose.
#[test]
fn theta_in_closed_form() {
    let mut random = Random(41);
    let squares: Rows = (0..4).map(|i| (0..4).map(|j| i128::from(i == j)).collect()).collect();
    let e8 = dynkin(8, &[(0, 1), (1, 2), (2, 3), (3, 4), (4, 5), (5, 6), (4, 7)]);
    let d4 = dynkin(4, &[(0, 1), (0, 2), (0, 3)]);
    assert_eq!((det(&e8), det(&d4)), (1, 4));
    type Count = fn(usize) -> u64;
    let odd: Count = |k| if k % 2 == 1 { 0 } else { 24 * (1..=k / 2).filter(|d| (k / 2) % d == 0 && d % 2 == 1).sum::<usize>() as u64 };
    let cases: [(&Rows, usize, Count); 3] = [
        (&squares, 200, |k| 8 * divisors(k, 1, 4)),
        (&e8, 8, |k| if k % 2 == 1 { 0 } else { 240 * divisors(k / 2, 3, 0) }),
        (&d4, 120, odd),
    ];
    for (g, bound, count) in cases {
        let n = g.len();
        let mut expected: Vec<u64> = (0..=bound).map(count).collect();
        expected[0] = 1;
        for steps in [0, 8] {
            let u = unimodular(&mut random, n, steps, 1);
            let h = times(&transposed(&u), &times(g, &u));
            let form = Form::new(n, &flat(&h), None).unwrap();
            assert_eq!(host(|h| form.theta(bound, h)).unwrap(), expected, "{h:?}");
        }
    }
}

#[test]
fn edges() {
    let none = Form::new(0, &[], None).unwrap();
    assert_eq!(host(|h| none.theta(3, h)), Ok(vec![1, 0, 0, 0]));
    assert!(host(|h| none.minimum(h)).unwrap().is_empty());
    assert!(host(|h| none.short(&big(0), &big(5), h)).unwrap().is_empty());
    assert_eq!(host(|h| none.closest(&big(1), &[], h)).unwrap().len(), 1);
    let one = Form::new(1, &[big(1)], None).unwrap();
    assert!(host(|h| one.short(&big(0), &big(-1), h)).unwrap().is_empty());
    assert!(host(|h| one.short(&big(5), &big(4), h)).unwrap().is_empty());
    // 0 is represented, by 0
    assert_eq!(rows(1, &host(|h| one.represent(&big(0), h)).unwrap()), [(0, vec![0])]);
    // halfway: both neighbours
    assert_eq!(rows(1, &host(|h| one.closest(&big(2), &[big(1)], h)).unwrap()), [(1, vec![0]), (1, vec![1])]);
    let error = |n, g: &[i128], u: Option<&[i128]>| {
        let g: Vec<BigInt> = g.iter().map(|&x| big(x)).collect();
        let u: Option<Vec<BigInt>> = u.map(|u| u.iter().map(|&x| big(x)).collect());
        Form::new(n, &g, u.as_deref()).err()
    };
    assert_eq!(error(2, &[1, 0, 0], None), Some(Error::Sizes));
    assert_eq!(error(2, &[1, 1, 0, 1], None), Some(Error::NotSymmetric));
    assert_eq!(error(2, &[1, 1, 1, 1], None), Some(Error::NotDefinite));
    assert_eq!(error(2, &[1, 2, 2, 1], None), Some(Error::NotDefinite));
    assert_eq!(error(2, &[0, 0, 0, 1], None), Some(Error::NotDefinite));
    assert_eq!(error(2, &[1, 0, 0, 1], Some(&[2, 0, 0, 1])), Some(Error::NotUnimodular));
    assert_eq!(error(2, &[1, 0, 0, 1], Some(&[1, 1, 1, 1])), Some(Error::NotUnimodular));
}

#[test]
fn stops_and_asks_for_room() {
    let n = 6;
    let unit: Vec<BigInt> = (0..n * n).map(|k| big(i128::from(k % (n + 1) == 0))).collect();
    let form = Form::new(n, &unit, None).unwrap();
    let mut polls = 0;
    let mut stop = || {
        polls += 1;
        polls > 3
    };
    assert_eq!(form.theta(10_000, &mut Host { stop: &mut stop, room: &mut |_| true }), Err(Error::Stopped));
    let short = form.short(&big(1), &big(1000), &mut Host { stop: &mut || false, room: &mut |b| b < 1 << 20 });
    assert_eq!(short, Err(Error::Memory));
}
