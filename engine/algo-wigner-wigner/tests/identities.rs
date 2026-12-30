//! Orthogonality, the Biedenharn-Elliott identity and all symmetries, in exact arithmetic.
mod common;
use common::*;

/// Sum over j3, m3 of (2 j3+1) (j1 j2 j3; m1 m2 m3) (j1 j2 j3; n1 n2 m3) = delta (DLMF 34.3.17), and the sum over
/// m1, m2 (34.3.16).
#[test]
fn three_j_orthogonality() {
    let mut r = Random(100);
    let mut same = 0;
    for k in 0..1000 {
        let max = if k < 950 { 14 } else { 80 };
        let (a, b) = (r.range(0, max), r.range(0, max));
        let (x, y) = (r.even(-a, a, a), r.even(-b, b, b));
        // the other pair: the same sum of projections (else every product is 0)
        let n = r.even((-a).max(x + y - b), a.min(x + y + b), a);
        let mut sum = Sum::default();
        for c in ((a - b).abs().max((x + y).abs())..=a + b).step_by(2) {
            let (p, q) = (j3([a, b, c], [x, y, -x - y]), j3([a, b, c], [n, x + y - n, -x - y]));
            sum.plus(&Sum::of(&p).times(&Sum::of(&q)).scaled(i64::from(c) + 1, 1));
        }
        same += i32::from(n == x);
        assert_eq!(sum, Sum::int(i64::from(n == x)), "{a} {b} {x} {y} {n}");
        // the other sum, over m1 at fixed m3
        let (c, d) = (r.side(a, b, 2 * max).unwrap(), r.side(a, b, 2 * max).unwrap());
        let m = r.even(-c.min(d), c.min(d), c);
        let mut sum = Sum::default();
        for x in ((-a).max(m - b)..=a.min(m + b)).step_by(2) {
            sum.plus(&Sum::of(&j3([a, b, c], [x, m - x, -m])).times(&Sum::of(&j3([a, b, d], [x, m - x, -m]))).scaled(i64::from(c) + 1, 1));
        }
        assert_eq!(sum, Sum::int(i64::from(c == d)));
    }
    assert!(same > 60 && same < 900);
}

/// DLMF 34.5.14.
#[test]
fn six_j_orthogonality() {
    let mut r = Random(200);
    let mut same = 0;
    for k in 0..1000 {
        let max = if k < 970 { 14 } else { 60 };
        let [a, b, _, d, e, f] = r.six(max);
        let g = r.both(a, e, d, b, 2 * max).unwrap();
        let mut sum = Sum::default();
        for c in ((a - b).abs().max((d - e).abs())..=(a + b).min(d + e)).step_by(2) {
            sum.plus(&Sum::of(&j6([a, b, c], [d, e, f])).times(&Sum::of(&j6([a, b, c], [d, e, g]))).scaled(i64::from(c + 1) * i64::from(f + 1), 1));
        }
        same += i32::from(f == g);
        assert_eq!(sum, Sum::int(i64::from(f == g)), "{a} {b} {d} {e} {f} {g}");
    }
    assert!(same > 60 && same < 900);
}

/// Biedenharn-Elliott (DLMF 34.5.16 in other letters):
/// sum over x of (-1)^(a+b+c+d+e+f+p+q+r+x) (2x+1) {a b x; c d p} {c d x; e f q} {e f x; b a r} = {p q r; e a d} {p q r; f b c}
#[test]
fn biedenharn_elliott() {
    let mut r = Random(300);
    let (mut count, mut nonzero) = (0, 0);
    while count < 1000 {
        let max = if count < 970 { 10 } else { 40 };
        // p in the triangles (a d p), (b c p); q in (c f q), (d e q); r in (e a r), (f b r)
        let [a, b, c, d, e, f] = [0; 6].map(|_| r.range(0, max));
        let (Some(p), Some(q), Some(s)) = (r.both(a, d, b, c, max), r.both(c, f, d, e, max), r.both(e, a, f, b, max)) else { continue };
        if (a + b + c + d) % 2 != 0 || (c + d + e + f) % 2 != 0 {
            continue;
        }
        let mut sum = Sum::default();
        for x in ((a - b).abs()..=a + b).step_by(2) {
            let sign = if (a + b + c + d + e + f + p + q + s + x) % 4 == 0 { 1 } else { -1 };
            sum.plus(&Sum::of(&j6([a, b, x], [c, d, p])).times(&Sum::of(&j6([c, d, x], [e, f, q]))).times(&Sum::of(&j6([e, f, x], [b, a, s]))).scaled(sign * i64::from(x + 1), 1));
        }
        let right = Sum::of(&j6([p, q, s], [e, a, d])).times(&Sum::of(&j6([p, q, s], [f, b, c])));
        assert_eq!(sum, right, "{a} {b} {c} {d} {e} {f} {p} {q} {s}");
        count += 1;
        nonzero += i32::from(right != Sum::default());
    }
    assert!(nonzero > 500, "{nonzero}");
}

/// DLMF 34.7.2.
#[test]
fn nine_j_orthogonality() {
    let mut r = Random(400);
    let (mut same, mut different) = (0, 0);
    while same + different < 400 {
        let [[a, b, _], [c, d, _], [e, f, g]] = r.nine(4);
        let (Some(e2), Some(f2)) = (r.side(a, c, 8), r.side(b, d, 8)) else { continue };
        if (e2 + f2 + g) % 2 != 0 || g > e2 + f2 || g < (e2 - f2).abs() {
            continue;
        }
        let mut sum = Sum::default();
        for x in ((a - b).abs()..=a + b).step_by(2) {
            for y in ((c - d).abs()..=c + d).step_by(2) {
                let w = i64::from(x + 1) * i64::from(y + 1) * i64::from(e + 1) * i64::from(f + 1);
                sum.plus(&Sum::of(&j9([[a, b, x], [c, d, y], [e, f, g]])).times(&Sum::of(&j9([[a, b, x], [c, d, y], [e2, f2, g]]))).scaled(w, 1));
            }
        }
        let equal = e == e2 && f == f2;
        assert_eq!(sum, Sum::int(i64::from(equal)), "{a} {b} {c} {d} {e} {f} {g} {e2} {f2}");
        if equal { same += 1 } else { different += 1 }
    }
    assert!(same > 10 && different > 10, "{same} {different}");
}

const ORDERS: [([usize; 3], bool); 6] = [([0, 1, 2], false), ([1, 2, 0], false), ([2, 0, 1], false), ([1, 0, 2], true), ([0, 2, 1], true), ([2, 1, 0], true)];

/// All 72: the square of Regge, whose rows are (-j1+j2+j3, j1-j2+j3, j1+j2-j3), (j-m), (j+m): an exchange of two rows
/// or two columns gives (-1)^(j1+j2+j3), the transposed square the same value.
#[test]
fn regge_symmetries() {
    let mut r = Random(500);
    for k in 0..400 {
        let (j, m) = r.three([12, 60, 700][k % 3]);
        let v = j3(j, m);
        let mut odd = v.clone();
        if !v.is_zero() && j.iter().sum::<i32>() / 2 % 2 != 0 {
            odd = j3(j, m.map(|x| -x)); // the value with the other sign, tested below through s, n, q
            assert_eq!((odd.s(), odd.n(), odd.q(), odd.is_negative()), (v.s(), v.n(), v.q(), !v.is_negative()));
        }
        let [a, b, c] = j;
        let square = [[(b + c - a) / 2, (a + c - b) / 2, (a + b - c) / 2], [0, 1, 2].map(|i| (j[i] - m[i]) / 2), [0, 1, 2].map(|i| (j[i] + m[i]) / 2)];
        for transposed in [false, true] {
            for (rows, x) in ORDERS {
                for (cols, y) in ORDERS {
                    let e = |i: usize, k: usize| if transposed { square[cols[k]][rows[i]] } else { square[rows[i]][cols[k]] };
                    let j = [0, 1, 2].map(|k| e(1, k) + e(2, k));
                    let m = [0, 1, 2].map(|k| e(2, k) - e(1, k));
                    if j.iter().any(|&x| x > 2000) {
                        continue;
                    }
                    assert_eq!(&j3(j, m), if x != y { &odd } else { &v }, "{j:?} {m:?}");
                }
            }
        }
    }
}

/// The 24 symmetries of the 6j symbol, and Regge's (DLMF 34.5.9 is one): together 144.
#[test]
fn six_j_symmetries() {
    let mut r = Random(600);
    for k in 0..400 {
        let [a, b, c, d, e, f] = r.six([12, 60, 500][k % 3]);
        let v = j6([a, b, c], [d, e, f]);
        // {a b c; d e f} = {a (b+c+e-f)/2 (b+c-e+f)/2; d (e+f+b-c)/2 (e+f-b+c)/2}, all numbers real, so doubled too
        let regge = [[a, (e + f + b - c) / 2, (e + f + c - b) / 2], [d, (b + c + e - f) / 2, (b + c + f - e) / 2]];
        for [p, q] in [[[a, b, c], [d, e, f]], regge] {
            for (o, _) in ORDERS {
                for flip in [[false; 3], [true, true, false], [true, false, true], [false, true, true]] {
                    let x = [0, 1, 2].map(|i| if flip[i] { q[o[i]] } else { p[o[i]] });
                    let y = [0, 1, 2].map(|i| if flip[i] { p[o[i]] } else { q[o[i]] });
                    if x.iter().chain(&y).all(|&j| j <= 2000) {
                        assert_eq!(j6(x, y), v, "{x:?} {y:?}");
                    }
                }
            }
        }
    }
}

/// The 72 symmetries of the 9j symbol: an exchange of two rows or columns gives (-1)^(sum of all j). A zero corner
/// gives a 6j symbol (DLMF 34.7.1).
#[test]
fn nine_j_symmetries() {
    let mut r = Random(700);
    let mut odd = 0;
    for k in 0..200 {
        let j = r.nine([5, 14, 40][k % 3]);
        let v = Sum::of(&j9(j));
        let s = if j.concat().iter().sum::<i32>() % 4 == 0 { 1 } else { -1 };
        odd += i32::from(s == -1 && v != Sum::default());
        for transposed in [false, true] {
            for (rows, x) in ORDERS {
                for (cols, y) in ORDERS {
                    let e = |i: usize, k: usize| if transposed { j[cols[k]][rows[i]] } else { j[rows[i]][cols[k]] };
                    let w = j9([0, 1, 2].map(|i| [0, 1, 2].map(|k| e(i, k))));
                    assert_eq!(Sum::of(&w).scaled(if x != y { s } else { 1 }, 1), v, "{j:?}");
                }
            }
        }
        // {a b c; d e c; g g 0} = (-1)^(b+d+c+g) / sqrt((2c+1)(2g+1)) {a b c; e d g}
        let [a, b, c, e, d, g] = r.six([10, 100, 400][k % 3]);
        let six = Sum::of(&j6([a, b, c], [e, d, g]));
        let f = i64::from(c + 1) * i64::from(g + 1);
        let sign = if (b + d + c + g) % 4 == 0 { 1 } else { -1 };
        assert_eq!(Sum::of(&j9([[a, b, c], [d, e, c], [g, g, 0]])), six.times(&Sum::sqrt(f)).scaled(sign, f));
    }
    assert!(odd > 3, "{odd}");
}
