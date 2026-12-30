//! Fixed numbers for every public function and every field of the results. They come from tools/fixed.py: exact values
//! computed twice, by SymPy 1.14.0 and by the sums of DLMF, chapter 34, in Python's integers, decimals with 25 digits of
//! 60. (The two 9j symbols in LARGE and the families come from the second of these alone.) This file uses nothing but the pack itself: neither check/ nor the engine.
//!
//! From the documentation of SymPy 1.14.0 (`sympy.physics.wigner`; BSD 3-Clause, NOTICE.md): the first 3j symbol; the first three
//! Clebsch-Gordan coefficients; the first two 6j symbols; the first W; the first two 9j symbols; the first Gaunt
//! coefficient.
use sf_wigner::*;

/// Kind, arguments, negative, s, n, q, value.
type Row = (&'static str, &'static [i32], bool, u64, u64, u64, f64);

#[rustfmt::skip]
const SMALL: &[Row] = &[
    ("3j", &[4, 12, 8, 0, 0, 0], false, 1, 715, 143, 1.8698939800169143556193e-1),
    ("3j", &[3, 4, 5, 1, 2, -3], false, 1, 210, 210, 6.900655593423542177961269e-2),
    ("3j", &[3, 4, 5, -3, 4, -1], true, 1, 35, 35, -1.690308509457033155019237e-1),
    ("3j", &[7, 6, 5, -3, 6, -3], false, 1, 7, 14, 1.889822365046136136072583e-1),
    ("3j", &[8, 6, 4, 2, -4, 2], true, 1, 35, 30, -1.972026594366538680855776e-1),
    ("3j", &[40, 30, 20, 6, -10, 4], false, 5157, 15598949954, 15598949954, 4.129043412482152560750772e-2),
    ("3j", &[6, 6, 4, 4, -4, 0], false, 0, 1, 1, 0.0),
    ("3j", &[2, 2, 2, 0, 0, 0], false, 0, 1, 1, 0.0),
    ("cg", &[3, 1, 4, 3, 1, 4], false, 1, 1, 1, 1.0),
    ("cg", &[3, 1, 2, 3, -1, 2], false, 1, 3, 2, 8.660254037844386467637232e-1),
    ("cg", &[3, 1, 2, -1, 1, 0], true, 1, 2, 2, -7.071067811865475244008444e-1),
    ("cg", &[5, 4, 3, 1, 2, 3], false, 3, 35, 35, 5.07092552837109946505771e-1),
    ("cg", &[5, 4, 3, 3, -2, 1], true, 1, 210, 105, -1.380131118684708435592254e-1),
    ("cg", &[12, 7, 9, -4, 3, -1], false, 2, 2145, 429, 2.159167585437652406557054e-1),
    ("6j", &[6, 6, 6, 6, 6, 6], true, 1, 1, 14, -7.142857142857142857142857e-2),
    ("6j", &[10, 10, 10, 10, 10, 10], false, 1, 1, 52, 1.923076923076923076923077e-2),
    ("6j", &[3, 4, 5, 2, 3, 4], false, 1, 42, 60, 1.080123449734643371827661e-1),
    ("6j", &[2, 4, 6, 5, 3, 3], true, 4, 14, 105, -1.425393290199596718317619e-1),
    ("6j", &[30, 28, 26, 24, 22, 20], false, 688103, 4790071, 201468003660, 7.475123007180117878419644e-3),
    ("w", &[6, 6, 6, 6, 6, 6], true, 1, 1, 14, -7.142857142857142857142857e-2),
    ("w", &[3, 4, 3, 2, 5, 4], false, 1, 42, 60, 1.080123449734643371827661e-1),
    ("w", &[3, 2, 1, 4, 3, 2], true, 1, 30, 60, -9.128709291752768557616163e-2),
    ("w", &[9, 8, 7, 6, 5, 4], true, 17, 15, 1260, -5.225453721073498972067263e-2),
    ("w", &[2, 2, 2, 0, 2, 2], false, 1, 1, 3, 3.333333333333333333333333e-1),
    ("9j", &[2, 2, 2, 2, 2, 2, 2, 2, 0], false, 1, 1, 18, 5.555555555555555555555556e-2),
    ("9j", &[1, 1, 0, 1, 3, 2, 0, 2, 2], false, 1, 1, 6, 1.666666666666666666666667e-1),
    ("9j", &[2, 4, 4, 3, 3, 4, 3, 5, 6], false, 1, 14, 2100, 1.781741612749495897897023e-3),
    ("9j", &[1, 2, 3, 2, 3, 3, 3, 3, 2], true, 1, 1, 360, -2.777777777777777777777778e-3),
    ("9j", &[8, 6, 4, 6, 8, 6, 4, 6, 8], false, 409, 1, 158760, 2.57621567145376669186193e-3),
    ("gaunt", &[2, 0, 2, 2, 0, -2], true, 1, 1, 2, -2.820947917738781434740397e-1),
    ("gaunt", &[4, 6, 2, 2, -4, 2], false, 1, 42, 14, 2.611690282654089920902975e-1),
    ("gaunt", &[8, 8, 4, -6, 4, 2], true, 5, 105, 154, -1.877020417299061074928169e-1),
    ("gaunt", &[20, 18, 14, 6, -10, 4], true, 308, 19, 7429, -1.019582146913923780165848e-1),
    ("gaunt", &[2, 2, 2, 0, 0, 0], false, 0, 1, 1, 0.0),
];

/// The same with the numbers of binary digits of s, n, q.
#[rustfmt::skip]
const LARGE: &[Row] = &[
    ("3j", &[2000, 2000, 2000, 2, -2, 0], true, 974, 2571, 2271, -3.029790621915761470994557e-4),
    ("3j", &[1999, 1000, 1501, -701, 200, 501], true, 615, 2195, 1724, -1.963973591779962444839561e-4),
    ("cg", &[1999, 1000, 1501, -701, 200, -501], false, 616, 2184, 1715, 7.611506282170466701624571e-3),
    ("6j", &[2000, 2000, 2000, 2000, 2000, 2000], true, 2576, 1, 2593, -1.401973292151482655093793e-5),
    ("6j", &[1001, 1200, 1401, 900, 1301, 1000], true, 1086, 683, 1442, -2.764672049605236177226621e-5),
    ("w", &[1001, 1200, 1301, 900, 1401, 1000], false, 1086, 683, 1442, 2.764672049605236177226621e-5),
    ("9j", &[100, 100, 100, 100, 100, 100, 100, 100, 100], false, 216, 1, 234, 5.106410803379770299968492e-6),
    ("9j", &[81, 70, 61, 90, 101, 71, 81, 81, 60], false, 133, 85, 194, 2.994176718054243950796832e-6),
    ("gaunt", &[2000, 2000, 2000, 600, -1000, 400], true, 1661, 1218, 2276, -7.400579568111653481468076e-3),
    // above 2j = 2000: from the sums of DLMF in Python's integers alone. In the last one factors from term to term are above 2^64
    ("3j", &[6000, 6002, 6004, 100, -60, -40], false, 2738, 8242, 6872, 1.767189283152210337674195e-4),
    ("3j", &[60000, 2, 60000, 4000, 2, -4002], true, 1, 50, 34, -2.880302196629616328903979e-3),
    ("3j", &[60000, 59998, 8, -4000, 4000, 0], false, 44, 116, 113, 4.506971606500742681319381e-4),
    ("3j", &[80000, 80000, 80000, 10, -4, -6], true, 39959, 104043, 91997, -7.578169787314106583555236e-6),
    ("cg", &[5001, 3000, 4001, 1001, -300, 701], false, 2719, 5704, 5576, 1.800765638274207957203341e-2),
    ("6j", &[4000, 4002, 4004, 3000, 3002, 3004], false, 3261, 2795, 4680, 2.906465502900293580713705e-7),
    ("w", &[5001, 4000, 4001, 3000, 6999, 5000], false, 1748, 6386, 5846, 2.836793296065813917588513e-273),
    ("gaunt", &[4000, 4000, 3000, 600, -1000, 400], false, 3415, 1280, 4062, 5.677177193045610734743659e-3),
    ("6j", &[120000, 120002, 120004, 121000, 121002, 121004], true, 157054, 9834, 161997, -1.437889636038149476861218e-8),
];

/// 2 j2, 2 j3, 2 m2, 2 m3; 2 j1 of the first value; how many; some (2 j1, value).
type FamilyRow = ([i32; 4], i32, usize, &'static [(i32, f64)]);

#[rustfmt::skip]
const FAMILIES: &[FamilyRow] = &[
    ([2, 2, 0, 0], 0, 3, &[(0, -5.773502691896257645091488e-1), (2, 0.0), (4, 3.651483716701107423046465e-1)]),
    ([5, 4, 3, -2], 1, 5, &[(1, 3.651483716701107423046465e-1), (3, 6.900655593423542177961269e-2), (5, -1.690308509457033155019237e-1), (7, -2.191252450446388339942831e-1), (9, -1.259881576697424090715055e-1)]),
    ([4, 6, 2, -4], 2, 5, &[(2, -3.086066999241838205221889e-1), (4, 0.0), (6, 1.889822365046136136072583e-1), (8, 1.972026594366538680855776e-1), (10, 1.019294382875251089274078e-1)]),
    ([3, 3, 1, 1], 2, 3, &[(2, 3.651483716701107423046465e-1), (4, 0.0), (6, -2.927700218845599538063154e-1)]),
    ([4, 4, 2, -2], 0, 5, &[(0, -4.472135954999579392818347e-1), (2, -1.825741858350553711523233e-1), (4, 1.195228609334393639968817e-1), (6, 2.390457218668787279937634e-1), (8, 1.593638145779191519958423e-1)]),
    ([2000, 1801, -500, 301], 199, 1802, &[(201, -3.372910007704961619757533e-22), (1001, -8.505125302737495388626055e-4), (1901, 2.266395755427319394314003e-4), (3801, 2.258889668613123986600102e-21)]),
    ([2000, 800, 2000, -798], 1202, 800, &[(1202, -1.732194490558563483552971e-2), (1600, -5.989978830068322621829225e-49), (2200, -1.476575039174828358688002e-157), (2798, -6.078558982198762709277672e-362)]),
    ([20000, 14000, 20000, -3000], 17000, 8501, &[(17000, 3.378213502563637210549226e-566), (20000, 2.535996864261795681795944e-54), (22000, 2.229823138060375920371981e-4), (25000, 6.506674370121019523154158e-131)]),
    ([200000, 200000, 100, 2], 102, 199950, &[(102, -6.27727321629019846187704e-4), (5000, -2.051545326512817367460175e-5), (399000, 1.42327447411927450515402e-5), (400000, -7.894638574955331487917184e-5)]),
    ([184448, 187066, -184444, -26924], 211368, 80074, &[(281256, -1.171091623999938209394653e-17)]),
    ([97650, 190788, -97646, 93486], 93138, 97651, &[(166678, -6.044333547829298638217581e-18)]),
];

fn call(kind: &str, x: &[i32], stop: Stop) -> Result<Exact, Error> {
    let t = |i: usize| [x[i], x[i + 1], x[i + 2]];
    match kind {
        "3j" => wigner_3j(t(0), t(3), stop),
        "cg" => clebsch_gordan(t(0), t(3), stop),
        "6j" => wigner_6j(t(0), t(3), stop),
        "w" => racah_w([x[0], x[1], x[2], x[3], x[4], x[5]], stop),
        "9j" => wigner_9j([t(0), t(3), t(6)], stop),
        "gaunt" => gaunt(t(0), t(3), stop),
        _ => panic!("{kind}"),
    }
}

fn one(kind: &str, x: &[i32]) -> Exact {
    call(kind, x, &mut || false).unwrap()
}

#[test]
fn small_values() {
    for &(kind, x, negative, s, n, q, value) in SMALL {
        let v = one(kind, x);
        assert_eq!((v.is_negative(), v.s().to_u64(), v.n().to_u64(), v.q().to_u64()), (negative, Some(s), Some(n), Some(q)), "{kind} {x:?}");
        assert_eq!((v.is_zero(), v.over_sqrt_pi()), (s == 0, kind == "gaunt" && s != 0), "{kind} {x:?}");
        assert_eq!(v.to_f64(&mut || false).unwrap().to_bits(), value.to_bits(), "{kind} {x:?}");
    }
}

#[test]
fn large_values() {
    for &(kind, x, negative, s, n, q, value) in LARGE {
        let v = one(kind, x);
        assert_eq!((v.is_negative(), v.s().bits(), v.n().bits(), v.q().bits()), (negative, s, n, q), "{kind} {x:?}");
        assert_eq!(v.to_f64(&mut || false).unwrap().to_bits(), value.to_bits(), "{kind} {x:?}");
    }
}

#[test]
fn families() {
    for &([j2, j3, m2, m3], first, count, some) in FAMILIES {
        let f = family_3j(j2, j3, m2, m3, &mut || false).unwrap();
        assert_eq!((f.two_j1_min, f.values.len()), (first, count), "{j2} {j3} {m2} {m3}");
        for &(j1, want) in some {
            let v = f.values[((j1 - first) / 2) as usize];
            // a unit in the last place; beside a sign change more (SPEC.md, 4.5), within 40 * 2^-53
            let most = if want.abs() < 1e-16 && some.len() == 1 { 40.0 } else { 2.0 } * f64::EPSILON / 2.0;
            assert!((v - want).abs() <= most * want.abs(), "{j2} {j3} {m2} {m3} {j1}: {v:e} {want:e}");
            assert!(v != 0.0 || v.to_bits() == want.to_bits());
        }
    }
}

/// How values and integers are printed, and the words of a long one.
#[test]
fn text_and_integers() {
    for (kind, x, text) in [
        ("3j", [4, 12, 8, 0, 0, 0], "sqrt(715)/143"),
        ("cg", [3, 1, 2, -1, 1, 0], "-sqrt(2)/2"),
        ("6j", [2, 4, 6, 5, 3, 3], "-4*sqrt(14)/105"),
        ("w", [6; 6], "-1/14"),
        ("gaunt", [4, 6, 2, 2, -4, 2], "sqrt(42)/(14*sqrt(pi))"),
        ("gaunt", [2, 2, 2, 0, 0, 0], "0"),
    ] {
        assert_eq!(one(kind, &x).to_string(), text);
    }
    let v = one("3j", &[40, 30, 20, 6, -10, 4]);
    assert_eq!((v.n().words(), v.n().bits(), v.n().to_string().as_str()), (&[15598949954][..], 34, "15598949954"));
    assert!(!v.n().is_one() && !v.n().is_zero());
    let one_ = one("cg", &[3, 1, 4, 3, 1, 4]);
    assert!(one_.s().is_one() && one_.n().is_one() && one_.q().is_one());
    let zero = one("3j", &[2, 2, 2, 0, 0, 0]);
    assert_eq!((zero.s().words(), zero.s().is_zero(), zero.s().bits(), zero.s().to_u64()), (&[][..], true, 0, Some(0)));
    assert_eq!(one("9j", &[100; 9]).s().to_u64(), None);
    assert_eq!(one("9j", &[100; 9]).s().words().len(), 4); // 216 bits
}

/// The errors and their texts, and the one limit.
#[test]
fn limits_and_errors() {
    assert_eq!(MAX_TWO_J_FAMILY, 1_000_000);
    let s = &mut || false;
    for (kind, len) in [("3j", 6), ("cg", 6), ("6j", 6), ("w", 6), ("9j", 9), ("gaunt", 6)] {
        let mut x = vec![0; len];
        x[0] = i32::MAX - 1;
        assert!(call(kind, &x, s).unwrap().is_zero(), "{kind}");
        x[0] = -1;
        assert_eq!(call(kind, &x, s), Err(Error::Negative), "{kind}");
        if len == 6 && !["6j", "w"].contains(&kind) {
            x[0] = 2;
            x[3] = 1;
            assert_eq!(call(kind, &x, s), Err(Error::Parity), "{kind}");
        }
    }
    assert!(family_3j(1_000_000, 0, 0, 0, s).is_ok());
    assert_eq!(family_3j(1_000_001, 0, 1, 0, s), Err(Error::TooLarge));
    assert_eq!(family_3j(0, -1, 0, 1, s), Err(Error::Negative));
    assert_eq!(family_3j(2, 2, 1, 0, s), Err(Error::Parity));
    let texts = [Error::Negative, Error::TooLarge, Error::Parity, Error::Cancelled].map(|e| e.to_string());
    assert_eq!(texts, ["an angular momentum is negative", "an angular momentum is above the limit", "j - m is not an integer", "cancelled"]);
}

/// Every function can be stopped.
#[test]
fn cancelled() {
    for &(kind, x, ..) in LARGE {
        let mut n = 0;
        let all = call(kind, x, &mut || {
            n += 1;
            false
        });
        assert!(all.is_ok() && n > 0);
        if n < 3 {
            continue; // a short sum
        }
        n = 0;
        let r = call(kind, x, &mut || {
            n += 1;
            n == 3
        });
        assert_eq!((r, n), (Err(Error::Cancelled), 3), "{kind}");
        assert_eq!(call(kind, x, &mut || true), Err(Error::Cancelled));
    }
    for at in 1..=3 {
        let mut n = 0;
        let r = family_3j(2000, 1801, -500, 301, &mut || {
            n += 1;
            n == at
        });
        assert_eq!((r, n), (Err(Error::Cancelled), at));
    }
}
