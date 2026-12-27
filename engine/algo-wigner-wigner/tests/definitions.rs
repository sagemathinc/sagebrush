//! Every symbol against its definition, for small arguments, in exact arithmetic.
mod common;
use common::*;
use sf_wigner::*;
use sf_wigner_check::{exact, nearest, Symbol};
use std::collections::HashMap;

/// 1/sqrt(x)
fn root_inverse(x: i64) -> Sum {
    Sum::sqrt(x).scaled(1, x)
}

/// Clebsch-Gordan coefficients from the highest-weight vector (J+ psi = 0, <j1 j1 j2 j-j1 | j j> > 0) by J-.
#[test]
fn clebsch_gordan_by_lowering_operators() {
    let mut count = 0;
    for j1 in 0..=10i64 {
        for j2 in 0..=10i64 {
            for j in ((j1 - j2).abs()..=j1 + j2).step_by(2) {
                // sqrt((j+m)(j-m+1)), doubled arguments
                let lower = |j: i64, m: i64| (j + m) / 2 * ((j - m) / 2 + 1);
                // J+ psi = 0 at (m1+1, m2): sqrt((j1-m1)(j1+m1+1)) c(m1, m2) + sqrt((j2-m2+1)(j2+m2)) c(m1+1, m2-1) = 0
                let mut psi: HashMap<i64, Sum> = HashMap::new();
                psi.insert(j1, Sum::int(1));
                let mut m1 = j1;
                let mut norm = Sum::int(1);
                while m1 - 2 >= -j1 && j - (m1 - 2) <= j2 {
                    let (m, m2) = (m1 - 2, j - m1 + 2);
                    let c = psi[&m1].times(&Sum::sqrt(lower(j2, m2) * lower(j1, m1))).scaled(-1, lower(j1, m1));
                    norm.plus(&c.times(&c));
                    psi.insert(m, c);
                    m1 = m;
                }
                // norm is rational: scale by 1/sqrt(norm)
                let (p, q) = norm.rational();
                let scale = Sum::sqrt(p * q).scaled(1, p);
                for c in psi.values_mut() {
                    *c = c.times(&scale);
                }
                let mut m = j;
                loop {
                    for m1 in (-j1..=j1).step_by(2) {
                        let m2 = m - m1;
                        let ours = cg([j1 as i32, j2 as i32, j as i32], [m1 as i32, m2 as i32, m as i32]);
                        let want = psi.get(&m1).cloned().unwrap_or_default();
                        assert_eq!(Sum::of(&ours), want, "{j1} {j2} {j} {m1} {m}");
                        exact(Symbol::ClebschGordan([j1 as i32, j2 as i32, j as i32], [m1 as i32, m2 as i32, m as i32]), &claim(&ours)).unwrap();
                        assert!(nearest(&claim(&ours), ours.to_f64(&mut || false).unwrap()));
                        count += 1;
                    }
                    if m == -j {
                        break;
                    }
                    let mut next: HashMap<i64, Sum> = HashMap::new();
                    for m1 in (-j1..=j1).step_by(2) {
                        let m2 = m - 2 - m1;
                        if m2.abs() > j2 {
                            continue;
                        }
                        let mut t = Sum::default();
                        if let Some(c) = psi.get(&(m1 + 2)) {
                            t.plus(&c.times(&Sum::sqrt(lower(j1, m1 + 2))));
                        }
                        if let Some(c) = psi.get(&m1) {
                            t.plus(&c.times(&Sum::sqrt(lower(j2, m2 + 2))));
                        }
                        next.insert(m1, t.times(&root_inverse(lower(j, m))));
                    }
                    psi = next;
                    m -= 2;
                }
            }
        }
    }
    assert!(count > 20_000, "{count}");
}

/// 3j from Clebsch-Gordan, by the entry's relation, and everything outside the selection rules.
#[test]
fn three_j_and_zeros() {
    let max = 5;
    for (a, b, c) in triples(max) {
        for x in -7..=7 {
            for y in -7..=7 {
                for z in -7..=7 {
                    if (a + x) % 2 != 0 || (b + y) % 2 != 0 || (c + z) % 2 != 0 {
                        assert_eq!(wigner_3j([a, b, c], [x, y, z], &mut never()), Err(Error::Parity));
                        assert_eq!(clebsch_gordan([a, b, c], [x, y, z], &mut never()), Err(Error::Parity));
                        continue;
                    }
                    let v = j3([a, b, c], [x, y, z]);
                    exact(Symbol::ThreeJ([a, b, c], [x, y, z]), &claim(&v)).unwrap();
                    let ok = (a + b + c) % 2 == 0 && c <= a + b && a <= b + c && b <= a + c && x + y + z == 0 && x.abs() <= a && y.abs() <= b && z.abs() <= c;
                    let w = Sum::of(&cg([a, b, c], [x, y, -z]));
                    if !ok {
                        assert!(v.is_zero() && !v.is_negative() && v.to_string() == "0" && w == Sum::default());
                        assert_eq!(v.to_f64(&mut || false).unwrap().to_bits(), 0);
                    } else {
                        let s = if (a - b - z) % 4 == 0 { 1 } else { -1 };
                        assert_eq!(Sum::of(&v).times(&Sum::sqrt(i64::from(c) + 1)).scaled(s, 1), w);
                    }
                }
            }
        }
    }
}

fn triples(max: i32) -> impl Iterator<Item = (i32, i32, i32)> {
    (0..=max).flat_map(move |a| (0..=max).flat_map(move |b| (0..=max).map(move |c| (a, b, c))))
}

/// DLMF 34.4.1: the 6j symbol as a sum over products of four 3j symbols. And Racah's W.
#[test]
fn six_j_from_three_j() {
    let mut count = 0;
    let max = 4;
    let mut table = HashMap::new();
    let mut three = |j: [i32; 3], m: [i32; 3]| table.entry((j, m)).or_insert_with(|| Sum::of(&j3(j, m))).clone();
    for (a, b, c) in triples(max) {
        for (d, e, f) in triples(max) {
            let v = j6([a, b, c], [d, e, f]);
            exact(Symbol::SixJ([a, b, c, d, e, f]), &claim(&v)).unwrap();
            assert!(nearest(&claim(&v), v.to_f64(&mut || false).unwrap()));
            // W(a b c d; e f) = (-1)^(a+b+c+d) {a b e; d c f}
            let w = racah_w([a, b, e, d, c, f], &mut never()).unwrap();
            exact(Symbol::Racah([a, b, e, d, c, f]), &claim(&w)).unwrap();
            let sign = if (a + b + e + d) % 4 == 0 { 1 } else { -1 };
            assert_eq!(Sum::of(&w), Sum::of(&v).scaled(sign, 1));
            let good = |x: i32, y: i32, z: i32| (x + y + z) % 2 == 0 && z <= x + y && x <= y + z && y <= x + z;
            if !(good(a, b, c) && good(a, e, f) && good(d, b, f) && good(d, e, c)) {
                assert!(v.is_zero());
                continue;
            }
            count += 1;
            let mut sum = Sum::default();
            for m1 in (-a..=a).step_by(2) {
                for m2 in (-b..=b).step_by(2) {
                    let m3 = -m1 - m2;
                    for n3 in (-f..=f).step_by(2) {
                        // m1 + n2 - n3 = 0, -n1 + m2 + n3 = 0
                        let (n2, n1) = (n3 - m1, m2 + n3);
                        let t = three([a, b, c], [m1, m2, m3]);
                        if m3.abs() > c || n2.abs() > e || n1.abs() > d {
                            continue;
                        }
                        let t = t.times(&three([a, e, f], [m1, n2, -n3])).times(&three([d, b, f], [-n1, m2, n3])).times(&three([d, e, c], [n1, -n2, m3]));
                        sum.plus(&t.scaled(if (d + n1 + e + n2 + f + n3) % 4 == 0 { 1 } else { -1 }, 1));
                    }
                }
            }
            assert_eq!(Sum::of(&v), sum, "{a} {b} {c} {d} {e} {f}");
        }
    }
    assert!(count > 500, "{count}");
}

/// DLMF 34.6.1: the 9j symbol as a sum over products of six 3j symbols.
#[test]
fn nine_j_from_three_j() {
    let mut count = 0;
    let mut r = Random(7);
    let mut cases: Vec<[[i32; 3]; 3]> = (0..60).map(|_| r.nine(3)).collect();
    for k in 0..3i32.pow(9) {
        let d = |i: u32| k / 3i32.pow(i) % 3;
        cases.push([[d(0), d(1), d(2)], [d(3), d(4), d(5)], [d(6), d(7), d(8)]]);
    }
    for j in cases {
        let v = j9(j);
        exact(Symbol::NineJ(j), &claim(&v)).unwrap();
        assert!(nearest(&claim(&v), v.to_f64(&mut || false).unwrap()));
        let good = |x: [i32; 3]| x.iter().sum::<i32>() % 2 == 0 && x.iter().max().unwrap() * 2 <= x.iter().sum();
        let col = |k: usize| [j[0][k], j[1][k], j[2][k]];
        if !(0..3).all(|k| good(j[k]) && good(col(k))) {
            assert!(v.is_zero());
            continue;
        }
        count += 1;
        let mut sum = Sum::default();
        let ms = |j: i32| (-j..=j).step_by(2);
        for a in ms(j[0][0]) {
            for b in ms(j[0][1]) {
                let c = -a - b;
                for d in ms(j[1][0]) {
                    for e in ms(j[1][1]) {
                        let f = -d - e;
                        let m = [[a, b, c], [d, e, f], [-a - d, -b - e, -c - f]];
                        if (0..9).any(|i| m[i / 3][i % 3].abs() > j[i / 3][i % 3]) {
                            continue;
                        }
                        let mut t = Sum::int(1);
                        for k in 0..3 {
                            t = t.times(&Sum::of(&j3(j[k], m[k]))).times(&Sum::of(&j3(col(k), [m[0][k], m[1][k], m[2][k]])));
                        }
                        sum.plus(&t);
                    }
                }
            }
        }
        assert_eq!(Sum::of(&v), sum, "{j:?}");
    }
    assert!(count > 250, "{count}");
}

/// P_l^m(x) / (1-x^2)^(m/2) for m >= 0 without the sign (-1)^m, by its definition d^(l+m)/dx^(l+m) (x^2-1)^l / (2^l l!):
/// coefficients times 2^l l!.
fn legendre(l: i64, m: i64) -> Vec<i64> {
    let mut p = vec![1i64];
    for _ in 0..l {
        let mut q = vec![0; p.len() + 2];
        for (i, c) in p.iter().enumerate() {
            q[i + 2] += c;
            q[i] -= c;
        }
        p = q;
    }
    for _ in 0..l + m {
        p = p.iter().enumerate().skip(1).map(|(i, c)| c * i as i64).collect();
    }
    p
}

/// Gaunt coefficients as integrals of polynomials: Y_lm = (-1)^m sqrt((2l+1)/(4 pi) (l-m)!/(l+m)!) P_l^m e^(i m phi)
/// for m >= 0, Y_l,-m = (-1)^m conj(Y_lm).
#[test]
fn gaunt_by_integration() {
    let fact = |n: i64| (1..=n).product::<i64>();
    let mut count = 0;
    let max = 6i64;
    for l1 in 0..=max {
        for l2 in 0..=max {
            for l3 in 0..=max {
                for m1 in -l1..=l1 {
                    for m2 in -l2..=l2 {
                        let (l, m) = ([l1, l2, l3].map(|x| 2 * x as i32), [m1, m2, -m1 - m2].map(|x| 2 * x as i32));
                        let v = gaunt(l, m, &mut never()).unwrap();
                        exact(Symbol::Gaunt(l, m), &claim(&v)).unwrap();
                        assert!(nearest(&claim(&v), v.to_f64(&mut || false).unwrap()));
                        assert_eq!(v.over_sqrt_pi(), !v.is_zero());
                        if (m1 + m2).abs() > l3 {
                            assert!(v.is_zero());
                            continue;
                        }
                        // the integral over phi is 2 pi; over x: (1-x^2)^(sum |m| / 2) times a polynomial
                        let (mut p, mut root, mut den, mut sign) = (vec![big(1)], Sum::int(1), big(1), 1);
                        let mut half = 0;
                        for (l, m) in [(l1, m1), (l2, m2), (l3, -m1 - m2)] {
                            let a = m.abs();
                            half += a;
                            // the sign (-1)^m of Y_lm for m > 0; for m < 0 it cancels against the one of the definition
                            if m > 0 && m % 2 != 0 {
                                sign = -sign;
                            }
                            root = root.times(&Sum::sqrt(2 * l + 1)).times(&Sum::sqrt(fact(l - a))).times(&root_of_factorial_inverse(l + a));
                            den *= big(1 << l) * big(fact(l));
                            let q = legendre(l, a);
                            let mut r = vec![big(0); p.len() + q.len() - 1];
                            for (i, x) in p.iter().enumerate() {
                                for (j, &y) in q.iter().enumerate() {
                                    r[i + j] += x * &big(y);
                                }
                            }
                            p = r;
                        }
                        for _ in 0..half / 2 {
                            let mut r = vec![big(0); p.len() + 2];
                            for (i, x) in p.iter().enumerate() {
                                r[i] += x;
                                r[i + 2] -= x;
                            }
                            p = r;
                        }
                        // integral of x^i from -1 to 1 = 2/(i+1) for even i; common denominator lcm(1..40)
                        let lcm = 5342931457063200i64;
                        let int = p.iter().enumerate().step_by(2).fold(big(0), |s, (i, x)| s + x * &big(2 * lcm / (i as i64 + 1)));
                        // 2 pi int / (4 pi)^(3/2) = int / (4 sqrt(pi))
                        let want = root.times(&Sum::fraction(int, den * big(lcm) * big(4))).scaled(sign, 1);
                        assert_eq!(over_pi(&v), want, "{l:?} {m:?}");
                        count += 1;
                    }
                }
            }
        }
    }
    assert!(count > 9000, "{count}");
}

fn root_of_factorial_inverse(n: i64) -> Sum {
    (1..=n).fold(Sum::int(1), |r, k| r.times(&root_inverse(k)))
}

/// The value times sqrt(pi).
fn over_pi(x: &Exact) -> Sum {
    let mut c = claim(x);
    c.over_sqrt_pi = false;
    Sum::from_claim(c)
}

/// DLMF 34.3.5, in the entry too: m = 0.
#[test]
fn closed_form_for_m_0() {
    let mut r = Random(1);
    let mut cases = vec![[2000, 2000, 2000], [2000, 2, 1998], [2000, 2, 2000], [2000, 1000, 1000], [0, 0, 0]];
    for max in [6, 20, 200, 1000] {
        for _ in 0..200 {
            let (a, b) = (2 * r.range(0, max), 2 * r.range(0, max));
            cases.extend(r.side(a, b, 2000).map(|c| [a, b, c]));
        }
    }
    let mut odd = 0;
    for j in cases {
        let v = j3(j, [0; 3]);
        let l = j.map(|x| i64::from(x / 2));
        let s: i64 = l.iter().sum();
        if s % 2 != 0 {
            assert!(v.is_zero());
            odd += 1;
            continue;
        }
        let fact = |a: i64, b: i64| (a + 1..=b).fold(big(1), |p, k| p * big(k)); // b!/a!
        // v^2 = (s-2l1)! (s-2l2)! (s-2l3)! / (s+1)! * ((s/2)! / prod (s/2-l)!)^2
        let (h, c) = (s / 2, claim(&v));
        let num = l.iter().fold(big(1), |p, x| p * fact(0, s - 2 * x)) * fact(0, h) * fact(0, h);
        let den = l.iter().fold(fact(0, s + 1), |p, x| p * fact(0, h - x) * fact(0, h - x));
        assert_eq!(&c.s * &c.s * &c.n * den, &c.q * &c.q * num, "{j:?}");
        assert_eq!(c.negative, h % 2 != 0);
    }
    assert!(odd > 200);
}
