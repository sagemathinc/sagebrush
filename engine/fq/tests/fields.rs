//! The axioms on random elements, and squares and quadratic roots against all elements of small fields. The moduli
//! are found here by brute force: g is irreducible when no monic polynomial of degree 1 to f/2 divides it.
use sagebrush_fq::{Fq, QuadRoots, ResidueField};

/// A monic polynomial from its number: the digits base p, then the leading 1.
fn monic(mut c: u64, d: usize, p: u64) -> Vec<u64> {
    let mut v: Vec<u64> = (0..d).map(|_| { let r = c % p; c /= p; r }).collect();
    v.push(1);
    v
}

fn divides(h: &[u64], g: &[u64], p: u64) -> bool {
    let mut r = g.to_vec();
    while r.len() >= h.len() {
        let c = r.pop().unwrap();
        let at = r.len() + 1 - h.len();
        for (i, &x) in h[..h.len() - 1].iter().enumerate() {
            r[at + i] = (r[at + i] + (p - c) * x) % p;
        }
    }
    r.iter().all(|&x| x == 0)
}

fn irreducible(p: u64, f: usize) -> Vec<u64> {
    (0..p.pow(f as u32)).map(|c| monic(c, f, p))
        .find(|g| (1..=f / 2).all(|d| (0..p.pow(d as u32)).all(|c| !divides(&monic(c, d, p), g, p)))).unwrap()
}

fn fields() -> Vec<ResidueField> {
    let mut out: Vec<ResidueField> = [2, 3, 5, 17, 65521, (1 << 32) - 5, u64::MAX - 58].map(ResidueField::prime).to_vec();
    for (p, f) in [(2, 2), (2, 3), (2, 4), (2, 7), (2, 12), (3, 2), (3, 3), (3, 5), (3, 7), (3, 8), (5, 2), (5, 3), (7, 2), (13, 2), (61, 2), (67, 2), (101, 3)] {
        out.push(ResidueField::new(p, irreducible(p, f)).unwrap());
    }
    for (p, f) in [(2, 7), (3, 3), (13, 2)] {
        out.push(ResidueField::new(p, irreducible(p, f)).unwrap().without_tables());
    }
    // the largest words: x^2 - c over the largest p = 3 mod 4 below 2^32 (-1 is no square there), and x^63 + x + 1, x^2 + x + 1
    out.push(ResidueField::new((1 << 32) - 5, vec![1, 0, 1]).unwrap());
    let mut g = vec![0; 64];
    (g[0], g[1], g[63]) = (1, 1, 1);
    out.push(ResidueField::new(2, g).unwrap());
    // the longest: 3^40 = the largest power of 3 below 2^64
    out.push(ResidueField::new(3, trinomial_3_40()).unwrap());
    out
}

/// An irreducible t^40 + a t^k + b modulo 3, by Rabin's test written out here: t^(3^40) = t, and t^(3^20) - t, t^(3^8) - t are prime to g.
fn trinomial_3_40() -> Vec<u64> {
    let mulmod = |a: &[u64], b: &[u64], g: &[u64]| {
        let mut r = vec![0u64; 79];
        for (i, x) in a.iter().enumerate() {
            for (j, y) in b.iter().enumerate() {
                r[i + j] += x * y;
            }
        }
        for d in (40..79).rev() {
            let c = r[d] % 3;
            for k in 0..40 {
                r[d - 40 + k] += c * (3 - g[k]);
            }
        }
        r.truncate(40);
        r.iter().map(|c| c % 3).collect::<Vec<u64>>()
    };
    let trim = |mut v: Vec<u64>| {
        while v.last() == Some(&0) {
            v.pop();
        }
        v
    };
    let coprime = |a: &[u64], g: &[u64]| {
        let (mut a, mut b) = (g.to_vec(), trim(a.to_vec()));
        while !b.is_empty() {
            while a.len() >= b.len() {
                let (d, c) = (a.len() - b.len(), a[a.len() - 1] * b[b.len() - 1] % 3);
                for (i, x) in b.iter().enumerate() {
                    a[d + i] = (a[d + i] + (3 - c) * x) % 3;
                }
                a = trim(a);
            }
            (a, b) = (b, a);
        }
        a.len() == 1
    };
    for k in 1..40 {
        for (a, b) in [(1, 1), (1, 2), (2, 1), (2, 2)] {
            let mut g = vec![0u64; 41];
            (g[0], g[k], g[40]) = (b, a, 1);
            let mut t = vec![0u64; 40];
            t[1] = 1;
            let mut x = t.clone();
            let mut good = true;
            for i in 1..=40 {
                x = mulmod(&mulmod(&x, &x, &g), &x, &g);
                if i == 8 || i == 20 {
                    let mut y = x.clone();
                    y[1] = (y[1] + 2) % 3;
                    good &= coprime(&y, &g);
                }
            }
            if good && x == t {
                return g;
            }
        }
    }
    panic!("no irreducible trinomial of degree 40 modulo 3")
}

fn random(s: &mut u64) -> u64 {
    *s ^= *s << 13;
    *s ^= *s >> 7;
    *s ^= *s << 17;
    *s
}

#[test]
fn axioms_inverses_and_roots() {
    let mut s = 99;
    for ff in fields() {
        let q = ff.q();
        for _ in 0..200 {
            let [a, b, c] = [0; 3].map(|_| random(&mut s) % q);
            assert_eq!(ff.mul(a, ff.add(b, c)), ff.add(ff.mul(a, b), ff.mul(a, c)));
            assert_eq!(ff.mul(ff.mul(a, b), c), ff.mul(a, ff.mul(b, c)));
            assert_eq!(ff.mul(a, b), ff.mul(b, a));
            assert_eq!(ff.add(a, ff.neg(a)), 0);
            assert_eq!(ff.add(ff.sub(a, b), b), a);
            assert_eq!(ff.pack(&ff.unpack(a)), a);
            assert_eq!(ff.pow(a, q), a);
            if a != 0 {
                assert_eq!(ff.mul(a, ff.inv(a).unwrap()), 1);
            }
            assert_eq!(ff.pow(ff.frobenius_root(a), ff.p()), a);
            assert_eq!(ff.sqrt(a).is_some(), ff.is_square(a));
            let r = ff.sqrt(ff.sqr(a)).unwrap();
            assert!(r == a || r == ff.neg(a));
            // (T - a)(T - b)
            let want = if a == b { [a, a] } else { [a.min(b), a.max(b)] };
            let got = match ff.quadratic_roots(ff.neg(ff.add(a, b)), ff.mul(a, b)) {
                QuadRoots::None => panic!("two roots were given"),
                QuadRoots::Double(t) => [t, t],
                QuadRoots::Two(t, u) => [t.min(u), t.max(u)],
            };
            assert_eq!(got, want);
        }
        assert_eq!(ff.inv(0), None);
    }
}

#[test]
fn all_quadratics_of_small_fields() {
    for ff in fields().iter().filter(|ff| ff.q() <= 128) {
        let q = ff.q();
        let squares = ff.elements().filter(|&a| ff.is_square(a)).count() as u64;
        assert_eq!(squares, if ff.p() == 2 { q } else { q.div_ceil(2) });
        for b in ff.elements() {
            for c in ff.elements() {
                let want: Vec<Fq> = ff.elements().filter(|&t| ff.add(ff.add(ff.sqr(t), ff.mul(b, t)), c) == 0).collect();
                let mut got = match ff.quadratic_roots(b, c) {
                    QuadRoots::None => vec![],
                    QuadRoots::Double(t) => vec![t],
                    QuadRoots::Two(t, u) => vec![t, u],
                };
                got.sort();
                assert_eq!(got, want, "q {} b {} c {}", q, b, c);
            }
        }
    }
}

/// Products by the schoolbook rule on the coordinates, against mul (tables, words and arrays); inverses too.
#[test]
fn products_by_the_definition() {
    let mut s = 7;
    for ff in fields() {
        let (p, f, q, g) = (ff.p() as u128, ff.f() as usize, ff.q(), ff.modulus_poly());
        let edge = [0, 1, 2 % q, q - 1, q - 2, q / ff.p(), q - q / ff.p()];
        for n in 0..1000 {
            let (a, b) = if n < 49 { (edge[n / 7], edge[n % 7]) } else { (random(&mut s) % q, random(&mut s) % q) };
            let (x, y) = (ff.unpack(a), ff.unpack(b));
            let mut r = vec![0u128; 2 * f];
            for i in 0..f {
                for j in 0..f {
                    r[i + j] = (r[i + j] + x[i] as u128 * y[j] as u128 % p) % p;
                }
            }
            for d in (f..2 * f).rev() {
                let c = r[d];
                for k in 0..=f {
                    r[d - f + k] = (r[d - f + k] + (p - c) * g[k] as u128 % p) % p;
                }
            }
            let want: Vec<u64> = r[..f].iter().map(|&c| c as u64).collect();
            assert_eq!(ff.unpack(ff.mul(a, b)), want, "q {q} a {a} b {b}");
            if a != 0 {
                let i = ff.inv(a).unwrap();
                assert!(i < q && ff.mul(i, a) == 1, "q {q} a {a}");
            }
        }
    }
}

#[test]
fn what_is_no_field_is_refused() {
    for (p, g) in [(9, vec![0, 1]), (15, vec![0, 1]), (0, vec![0, 1]), (1, vec![0, 1]), (5, vec![]), (5, vec![1]), (5, vec![1, 0, 2]), (5, vec![7, 0, 1])] {
        assert!(ResidueField::new(p, g.clone()).is_none(), "p {p} g {g:?}");
    }
    let mut g = vec![0; 65];
    (g[0], g[64]) = (1, 1);
    assert!(ResidueField::new(2, g).is_none());
    assert!(ResidueField::new(4294967311, vec![1, 0, 1]).is_none());
    // a reducible modulus can't be told in new, but no call runs on: t^2 - 1 modulo 5, modulo 4294967291, and t^20 + 1 modulo 2
    let mut g = vec![0; 21];
    (g[0], g[20]) = (1, 1);
    for (p, g, zero_divisor) in [(5, vec![4, 0, 1], 5 + 4), (4294967291, vec![4294967290, 0, 1], 2 * 4294967291 - 1), (2, g, 3)] {
        let ff = ResidueField::new(p, g).unwrap();
        assert!(std::panic::catch_unwind(|| ff.inv(zero_divisor)).is_err(), "p {p}");
    }
    // a square root there is right or a panic (each is squared before it's given), and comes to an end
    let ff = ResidueField::new(65537, vec![65536, 0, 1]).unwrap();
    let mut s = 3;
    for _ in 0..40 {
        let a = random(&mut s) % ff.q();
        if let Ok(Some(r)) = std::panic::catch_unwind(|| ff.sqrt(ff.sqr(a))) {
            assert_eq!(ff.sqr(r), ff.sqr(a));
        }
    }
}
