//! Families against exact values (check::family), for all small and many large arguments.
mod common;
use common::*;
use sf_wigner::*;
use sf_wigner_check as check;

const U: f64 = 1.0 / 9007199254740992.0; // 2^-53

/// Of the four values in `true_zeros_and_small_values`.
const EXACT: [f64; 4] = [-1.171091623999938209394653e-17, 1.614430304429109797142448e-17, 3.447601643389339735448325e-17, -6.044333547829298638217581e-18];

fn family(j2: i32, j3: i32, m2: i32, m3: i32) -> Family {
    family_3j(j2, j3, m2, m3, &mut never()).unwrap()
}

/// The largest relative error in units of 2^-53, after the check of every value.
fn error(j2: i32, j3: i32, m2: i32, m3: i32, most: f64) -> f64 {
    let f = family(j2, j3, m2, m3);
    let e = check::family(j2, j3, m2, m3, f.two_j1_min, &f.values, most * U).unwrap_or_else(|e| panic!("{e:?} {j2} {j3} {m2} {m3}"));
    e.into_iter().fold(0.0, f64::max) / U
}

/// Families with 1, 2, 3, ... members, all zeros exact.
#[test]
fn all_small() {
    let (mut one, mut two, mut zeros, mut worst) = (0, 0, 0, 0f64);
    for j2 in 0..=9 {
        for j3 in 0..=9 {
            for m2 in (-j2..=j2).step_by(2) {
                for m3 in (-j3..=j3).step_by(2) {
                    let f = family(j2, j3, m2, m3);
                    one += i32::from(f.values.len() == 1);
                    two += i32::from(f.values.len() == 2);
                    for (k, x) in f.values.iter().enumerate() {
                        let j1 = f.two_j1_min + 2 * k as i32;
                        let v = j3_(j1, j2, j3, m2, m3);
                        zeros += i32::from(v.is_zero());
                        // a zero is found exactly here, not only nearly
                        assert_eq!(x.to_bits() == 0, v.is_zero(), "{j1} {j2} {j3} {m2} {m3}");
                    }
                    worst = worst.max(error(j2, j3, m2, m3, 1.01));
                }
            }
        }
    }
    println!("{one} {two} {zeros} {worst}");
    assert!(one > 100 && two > 100 && zeros > 100);
}

fn j3_(j1: i32, j2: i32, j3_: i32, m2: i32, m3: i32) -> Exact {
    j3([j1, j2, j3_], [-m2 - m3, m2, m3])
}

#[test]
fn random() {
    let mut r = Random(2000);
    for (max, n) in [(30, 400), (200, 200), (700, 40), (2000, 6)] {
        let mut worst = 0f64;
        for _ in 0..n {
            let (a, b) = (r.range(0, max), r.range(0, max));
            worst = worst.max(error(a, b, r.even(-a, a, a), r.even(-b, b, b), 1.01));
        }
        println!("{max}: {worst}");
    }
}

/// Long forbidden regions at one end or both, values below the range of doubles, m = 0 with every second value 0.
#[test]
fn shapes() {
    // true zeros where m2 = m3 and j2 isn't j3, so that only one of the two parts of X is 0
    for (j2, j3, m, j1) in [(15, 9, 5, 16), (17, 7, 3, 16), (34, 24, 22, 52), (47, 41, 23, 50)] {
        let f = family(j2, j3, m, m);
        assert_eq!(f.values[((j1 - f.two_j1_min) / 2) as usize].to_bits(), 0);
        assert!(error(j2, j3, m, m, 1.01) <= 1.0);
    }
    // in the last one the scale changes between the two values at the joint
    chosen(&[(1999, 1, 1, 1), (1999, 2, 1, 0), (1999, 0, 5, 0), (1999, 40, 1999, -40), (1999, 40, 3, 0), (140, 510, -200, -200), (400, 400, 2, -2), (400, 400, 400, 400), (1100, 1100, 1100, -1100), (2000, 800, 2000, -798)]);
}

#[test]
#[ignore = "long"]
fn shapes_long() {
    chosen(&[
        (2000, 2000, 0, 0),
        (2000, 2000, 2, 0),
        (2000, 2000, 2, -2),
        (2000, 2000, 1000, -1000),
        (2000, 2000, 2000, -2000),
        (2000, 2000, 2000, -1998),
        (2000, 2000, 2000, 2000),
        (2000, 2000, 2000, 0),
        (2000, 2000, 1000, 1000),
        (2000, 1000, 1000, 1000),
        (2000, 1000, -2000, 1000),
        (2000, 1000, 1800, -900),
        (2000, 1001, 0, 1),
        (1999, 1, 1, 1),
        (1999, 2, 1, 0),
        (1999, 0, 5, 0),
        (1999, 40, 1999, -40),
        (1999, 40, 3, 0),
        (140, 510, -200, -200),
    ]);
}

fn chosen(families: &[(i32, i32, i32, i32)]) {
    let mut line = String::new();
    for &(j2, j3, m2, m3) in families {
        line += &format!("{j2} {j3} {m2} {m3}: {:.2}\n", error(j2, j3, m2, m3, 1.01));
    }
    println!("{line}");
}

/// Zeros and small values at large 2j, where the rounding errors are largest. A zero is proved by its sum: with two terms
/// (m2 = -j2 + 1) they are equal, that is a x y = (b-x+1) (c-y+1) in the notation of SPEC.md, 3.1, y = 1.
#[test]
fn true_zeros_and_small_values() {
    let at = |f: &Family, j1: i32| f.values[((j1 - f.two_j1_min) / 2) as usize];
    for (j2, j3, m2, m3, j1) in [
        (199983, 199980, -199981, 191818, 57135),
        (189906, 197100, -189904, 188948, 56106),
        (198385, 199241, -198383, 183713, 78496),
        (1518, 1738, -1516, 1200, 1296),
    ] {
        let [a, b, c] = [j1 + j2 - j3, j1 - j2 + j3, j2 + j3 - j1].map(|x| i64::from(x / 2));
        let (x, y) = (i64::from((j1 + m2 + m3) / 2), i64::from((j2 + m2) / 2));
        assert_eq!((y, a * x * y), (1, (b - x + 1) * c));
        let f = family(j2, j3, m2, m3);
        assert_eq!(at(&f, j1).to_bits(), 0, "{j2} {j3} {m2} {m3}");
        assert!(at(&f, j1 - 2) != 0.0 && at(&f, j1 + 2) != 0.0);
    }
    // a zero with a sum of 99000 terms: j1 = j3, m1 = m3 and j1+j2+j3 odd, so the exchange of 1 and 3 changes the sign
    let f = family(199998, 200000, -2000, 1000);
    assert_eq!(at(&f, 200000).to_bits(), 0);
    let f = family(999998, 1000000, -2000, 1000);
    assert_eq!(at(&f, 1000000).to_bits(), 0);
    // less than 2^-30 of the next value, and not 0; the exact values are those of tools/compare.py small
    for (j2, j3, m2, m3, j1, exact) in [
        (184448, 187066, -184444, -26924, 281256, EXACT[0]),
        (198858, 169666, -198854, -64806, 306992, EXACT[1]),
        (93322, 164554, -93318, -132812, 246240, EXACT[2]),
        (97650, 190788, -97646, 93486, 166678, EXACT[3]),
    ] {
        let f = family(j2, j3, m2, m3);
        let v = at(&f, j1);
        assert!(v.abs() < at(&f, j1 + 2).abs() / 1073741824.0);
        assert!((v / exact - 1.0).abs() < 40.0 * U, "{v:?}");
    }
}

/// Too large for the exact check: the orthogonality of two families (DLMF 34.3.17) and exact end values.
#[test]
fn very_large() {
    for (j2, j3, m2, m3) in [(20000, 20000, 0, 0), (200000, 200000, 2, -100), (200000, 100000, 60000, 80000), (1000000, 1000000, -2, 100), (1000000, 999998, 999000, -1000), (20001, 200000, 20001, -200000)] {
        let f = family(j2, j3, m2, m3);
        assert_eq!(f.two_j1_min, (j2 - j3).abs().max((m2 + m3).abs()));
        assert_eq!(f.values.len() as i32, (j2 + j3 - f.two_j1_min) / 2 + 1);
        let g = family(j2, j3, m2 - 2, m3 + 2);
        let (mut one, mut none) = (0.0, 0.0);
        for (k, x) in f.values.iter().enumerate() {
            let w = f64::from(f.two_j1_min + 2 * k as i32 + 1);
            one += w * x * x;
            none += w * x * g.values.get(k + ((f.two_j1_min - g.two_j1_min) / 2) as usize).unwrap_or(&0.0);
        }
        assert!((one - 1.0).abs() < 1e-12 && none.abs() < 1e-12, "{one} {none}");
    }
}

#[test]
fn errors() {
    let s = &mut never();
    assert_eq!(family_3j(-1, 0, 0, 0, s), Err(Error::Negative));
    assert_eq!(family_3j(0, 1_000_001, 0, 0, s), Err(Error::TooLarge));
    assert_eq!(family_3j(2, 2, 0, 1, s), Err(Error::Parity));
    let empty = Family { two_j1_min: 0, values: vec![] };
    assert_eq!(family_3j(2, 2, 4, 0, s), Ok(empty.clone()));
    assert_eq!(family_3j(2, 2, 0, i32::MIN, s), Ok(empty.clone()));
    assert_eq!(family_3j(2, 2, 0, 4, s), Ok(empty));
    // a short family: asked at the start and after the joint, where each time a stop is obeyed
    for at in 0..3 {
        let mut n = 0;
        let r = family_3j(2, 2, 2, 0, &mut || {
            n += 1;
            n == at
        });
        assert_eq!((n, r.is_err()), if at == 0 { (2, false) } else { (at, true) });
    }
    let mut n = 0;
    let all = family_3j(20000, 20000, 0, 0, &mut || {
        n += 1;
        false
    });
    assert_eq!(all.unwrap().values.len(), 20001);
    // two runs with 20003 values together, a question at least every 256
    assert!(n >= 20003 / 256 && n < 200, "{n}");
    for at in 1..=n {
        let mut k = 0;
        let r = family_3j(20000, 20000, 0, 0, &mut || {
            k += 1;
            k == at
        });
        assert_eq!((r, k), (Err(Error::Cancelled), at));
    }
}

/// check::family on doctored families: subnormal values, zeros and their signs.
#[test]
fn doctored() {
    let good = family(1094, 1094, 1094, -1094);
    let go = |v: &[f64]| check::family(1094, 1094, 1094, -1094, 0, v, 1.01 * U).map(|_| ());
    assert_eq!(go(&good.values), Ok(()));
    let tiny = good.values.iter().position(|v| *v != 0.0 && v.abs() < 1e-310).unwrap();
    let gone = good.values.iter().position(|v| *v == 0.0).unwrap();
    // 2^-1073 to 2^-1070: not far above what may become 0
    let least = good.values.iter().position(|v| (1e-323..8e-323).contains(&v.abs())).unwrap();
    let with = |i: usize, x: f64| {
        let mut v = good.values.clone();
        v[i] = x;
        go(&v)
    };
    let x = good.values[tiny];
    assert_eq!(with(tiny, f64::from_bits(x.to_bits() + 2)), Err(check::Refusal::Size));
    assert_eq!(with(tiny, 0.0f64.copysign(x)), Err(check::Refusal::Size));
    assert_eq!(with(least, 0.0f64.copysign(good.values[least])), Err(check::Refusal::Size));
    assert_eq!(with(gone, -good.values[gone]), Err(check::Refusal::Sign));
    assert_eq!(check::family(4, 4, 0, 0, 0, &family(4, 4, 0, 0).values, U).map(|_| ()), Ok(()));
    let mut v = family(4, 4, 0, 0).values;
    v[1] = -0.0;
    assert_eq!(check::family(4, 4, 0, 0, 0, &v, U), Err(check::Refusal::Sign));
}
