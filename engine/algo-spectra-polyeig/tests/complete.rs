//! Sets of eigenvalues that are complete, or are said not to be. The reproducers of the first review are here.
mod common;
use common::*;
#[path = "common/family.rs"]
mod family;
use polyeig::*;

const ALL: Options = Options { left: true, refine: true, rank_tol: None, scale: None };
fn both(p: &[Vec<f64>], n: usize) -> [Polyeig; 2] {
    [false, true].map(|left| polyeig(&refs(p), n, Options { left, ..ALL }, &never).unwrap())
}
fn is(z: C64, re: f64, tol: f64) -> bool {
    (z.re - re).abs() <= tol * re.abs() && z.im == 0.0
}

/// P = [c z^2, 0; z^3, 1 + z]: 0, 0, -1 (condition number c) and three infinite ones. Joined runs with equal, wrong counts used to
/// give 0, 0 and four infinite ones with the backward error 0.
#[test]
fn lost_when_joined() {
    for c in [1e3, 1e6, 1e7, 1e8, 1e9, 1e10, 1e12] {
        for r in both(&[vec![0., 0., 0., 1.], vec![0., 0., 0., 1.], vec![c, 0., 0., 0.], vec![0., 1., 0., 0.]], 2) {
            assert!(r.complete && r.worst < 1e-14 && r.z[..2] == [C64::ZERO; 2] && is(r.z[2], -1.0, 1e-15 * c) && r.beta[3..] == [0.0; 3], "{c} {:?}", r.z);
        }
    }
}

/// det P = -2 (c z^2 + 1)(z^3 + 2 c z^2 + c z - 2): 2/c, +-i c^(-1/2), -1/2, -2 c and infinity, none ill-conditioned. With c = 1e20 the run
/// with the smallest backward error used to be taken: 2/c and five times infinity. (For 1e24 nothing helps, and the result is marked.)
#[test]
fn lost_when_not_joined() {
    for c in [1e4, 1e8, 1e12, 1e16, 1e20, 1e24] {
        for r in both(&[vec![0., 2., -2., 2.], vec![0., 0., c, 0.], vec![0., 2. * c, 2. * c, 0.], vec![0., 0., 1., -3.]], 2) {
            let right = is(r.z[0], 2.0 / c, 1e-3) && (r.z[1].abs() * c.sqrt() - 1.0).abs() < 1e-3 && (r.z[2].abs() * c.sqrt() - 1.0).abs() < 1e-3 && is(r.z[3], -0.5, 1e-3) && is(r.z[4], -2.0 * c, 1e-3) && r.beta[5] == 0.0;
            assert!(r.complete == right && (right || c == 1e24), "{c} {:?}", r.z);
        }
    }
}

/// A cube root of a tiny number, and one large eigenvalue, lost in the same way.
#[test]
fn lost_cube_roots() {
    let c = 1e10;
    for r in both(&[vec![-3., 0., 3., 0.], vec![2. * c, 0., 0., 0.], vec![0., 1., 0., 0.], vec![0., 2. * c, -2. * c, 0.], vec![-1., 2., 0., 0.]], 2) {
        let finite = r.beta.iter().filter(|b| **b > 0.0).count();
        assert!(r.complete && finite == 7 && r.z[2].abs() > 0.0, "{:?}", r.z);
    }
}

/// P = L diag(p_1, ...) R from round 2's check review, all entries exact (rows; the p_j by ascending powers), and an eigenvalue that was lost
/// without a mark: replaced by infinity, or 2.5 % off. The last one, +-2.83 i, was 4 % off, though the pack had found it before.
#[test]
fn lost_without_a_mark() {
    let t = |e: i32| 2f64.powi(e);
    type Case<'a> = (usize, &'a [f64], &'a [f64], Vec<[f64; 3]>, C64);
    let real = |x: f64| C64::new(x, 0.0);
    let cases: [Case; 4] = [
        (3, &[1., 0., 0., 1., 1., 0., 0., -1., 1.], &[1., 1., 0., 0., 1., 1., 0., 0., 1.], vec![[0., -t(24), t(-18)], [1. / 16., 0., 0.], [768., -32., -0.75 * t(-15)]], real(-1398125.332645)),
        (3, &[1., 0., 0., 1., 1., 0., -1., 0., 1.], &[1., 0., -1., 0., 1., 1., 0., 0., 1.], vec![[0., -100663296., -t(-28)], [8., 0., -0.75 * t(-16)], [-8., 0., 0.]], real(-2.70215977642e16)),
        (3, &[1., 0., 0., 0., 1., 0., 1., 0., 1.], &[1., -1., 0., 0., 1., 1., 0., 0., 1.], vec![[0., -t(-24), -t(-14)], [-0.75, -32., t(-7)], [0.25, t(29), 96.]], real(-0.023437365890865)),
        (2, &[1., 0., -1., 1.], &[1., 1., 0., 1.], vec![[t(28), t(8), t(25)], [6. * t(-16), t(-8), -t(-24)]], C64::new(-t(-18), 8f64.sqrt())),
    ];
    for (i, (n, l, r, p, lost)) in cases.iter().enumerate() {
        let a: Vec<Vec<f64>> = (0..3).map(|k| (0..n * n).map(|e| (0..*n).map(|j| l[e % n * n + j] * p[j][k] * r[j * n + e / n]).sum()).collect()).collect();
        for x in both(&a, *n) {
            assert!(x.z.iter().any(|z| (*z - *lost).abs() < 1e-7 * lost.abs()) && x.worst < 1e-14, "{i}: {:?}", x.z);
            // the first three: 0 or infinity is an eigenvalue twice, with the norms far apart. The last one is marked for another reason:
            // the root 65536 of p_2 has the condition number 2e9, and changes of the A_i by an ulp of their norms move it by 10 %
            assert_eq!((x.blind, x.complete), (i < 3, i < 3), "{i} {}", x.misfit);
        }
    }
}

/// Inputs A, B and C of round 3's hostile review (rows): the set returned had errors of 5e-7, 1.6e-8 and 2.5e-11 in these eigenvalues, though the first
/// run was accurate. The roots of det P are exact, their condition numbers from check/fixed.py (sympy and mpmath, 50 digits).
#[test]
fn accurate_sets_are_kept() {
    type Case<'a> = (usize, &'a [&'a [f64]], &'a [(f64, f64)]);
    let cases: [Case; 3] = [
        (3, &[&[0., -2., 2., 3., -1., -5., -3., 5., 1.], &[7., -7., 0., -3., 2., -2., -11., 12., 2.], &[-7., 7., 4., 7., -6., -6., 6., -7., -1.], &[-5., 5., -3., 2., -2., 6., 11., -11., -3.], &[-2., 5., 0., 2., -5., 0., 2., -5., 0.]],
            &[(2.0, 1565.2585937170229), (1.0, 860.88211662766816), (-1.0, 70.613686805955482), (1.0 / 3.0, 1.8902070641615634e5)]),
        (3, &[&[0., 1., -1., 0., 1., -1., 0., 1., -1.], &[3., 1., 2., 2., 0., 3., 2., 2., 1.], &[-2., 1., 0., -1., 0., 1., -1., -1., 2.], &[0., -3., 3., 2., -3., 3., 2., -3., 3.], &[-2., 2., -2., -2., 2., -2., -2., 2., -2.]],
            &[(2.0, 52.091743436085147), (-1.0, 58.909778656698515), (-3.0, 3486.8060094154273), (0.5, 16.964726015902716)]),
        (2, &[&[0., 0., -1., -1.], &[-1., 0., 1., 2.], &[2., 0., 3., 1.], &[0., 0., -2., -2.], &[-2., -2., -2., -2.]], &[(1.0, 22.504895207835707), (-1.0, 2.5005439119817452)]),
    ];
    for (i, (n, a, roots)) in cases.iter().enumerate() {
        let a: Vec<Vec<f64>> = a.iter().map(|a| (0..n * n).map(|e| a[e % n * n + e / n]).collect()).collect();
        for x in both(&a, *n) {
            println!("{i}: complete {} misfit {:.3} worst {:e}", x.complete, x.misfit, x.worst);
            assert!(x.worst < 1e-14 && x.blind, "{i}: {:e}", x.worst);
            for (z, kappa) in *roots {
                let j = (0..x.z.len()).min_by(|j, k| (x.z[*j].re - z).abs().total_cmp(&(x.z[*k].re - z).abs())).unwrap();
                assert!(is(x.z[j], *z, 100.0 * kappa * f64::EPSILON) && (x.kappa.is_empty() || (x.kappa[j] / kappa - 1.0).abs() < 1e-6), "{i} {z}: {:?}", x.z[j]);
            }
        }
    }
}

/// diag(p_j) with changes of basis as in `lost_without_a_mark` (columns): the root -2^43 (condition number 8.3) of p_2, exact. An accurate set lacks it. The
/// set chosen has it with the error 2e-13, too vaguely for a verdict, and only a third set shows it clearly.
#[test]
fn accurate_but_not_whole() {
    let (a, b, c) = (47.999969482421875, 48.000030517578125, 0.0001220703125);
    let (e, f) = (2f64.powi(-16), 134217728.0);
    let p = [
        vec![-48., 48., 48., -48., a, b, -48., a, 47.998565673828125],
        vec![-c, c, c, -c, -f + c, f + c, -c, -f + c, 167772160.0 + c],
        vec![0., 0., 0., 0., -e, e, 0., -e, e],
    ];
    for x in both(&p, 3) {
        assert!(x.z.iter().any(|z| is(*z, -(2f64.powi(43)), 1e-5)) && x.worst < 1e-12, "{:?} {:e} {}", x.z, x.worst, x.misfit);
    }
}

/// More small integer matrices with rational roots, and Jordan chains at 0 and infinity: no large errors, every simple root as good as its condition
/// number says. About one in 40 is marked (`complete` false), and it is right all the same.
#[test]
fn rational_roots() {
    let mut r = Rng(1);
    let (mut roots, mut marked) = (0, 0);
    for case in 0..6000 {
        let (n, a, known) = family::rational(&mut r);
        let x = polyeig(&refs(&a), n, Options { left: case % 2 == 0, ..ALL }, &never).unwrap();
        if x.regularity.singular {
            continue;
        }
        assert!(x.worst < 1e-13, "{case}: {:e} {a:?}", x.worst);
        marked += !x.complete as u32;
        for (z, kappa) in known {
            roots += 1;
            let e = x.z.iter().map(|w| (*w - C64::new(z, 0.0)).abs()).fold(f64::INFINITY, f64::min);
            assert!(e < 100.0 * kappa * f64::EPSILON * z.abs(), "{case}: {z} off by {e:e}, kappa {kappa:e} {a:?}");
        }
    }
    println!("{roots} roots, {marked} marked");
    assert!(roots > 10000 && marked < 300, "{roots} {marked}");
}

/// P = D L diag(p_j) R E with integer L, p_j, R and powers of 2 in D and E: norms within a factor of 5, but entries from 2^7 to 2^48. 3 is a root with the condition
/// number 1.5e12. By default a set with errors of 6e-14 is returned in which it was off by 0.33, with only `blind` set; `scale` 0, which is the default one here,
/// makes one set, and that is accurate. (SPEC.md, "Not proved, left out". What the default returns depends on the last bits of QZ.)
#[test]
fn entries_far_apart() {
    let a: [&[f64]; 4] = [
        &[1536., 0., 384., -402653184., 0., -201326592., 100663296., 105553116266496., -1536., -768., 0., 805306368., 0., -3145728., 1572864., 1099511627776.],
        &[-3584., 0., -896., 939524096., 0., 939524096., -469762048., -492581209243648., 3584., 3584., -896., -2818572288., 0., 14680064., -7340032., -7696581394432.],
        &[1024., 0., 256., -268435456., 0., -872415232., 436207616., 457396837154816., -1024., -3328., 1152., 1744830464., 0., -13631488., 5767168., 6047313952768.],
        &[0., 0., 0., 0., 0., -402653184., 201326592., 211106232532992., 0., -1536., 896., 939524096., 0., -6291456., 3670016., 3848290697216.],
    ];
    let off = |x: &Polyeig| x.z.iter().map(|z| (*z - C64::new(3.0, 0.0)).abs() / 3.0).fold(f64::INFINITY, f64::min);
    let x = polyeig(&a, 4, ALL, &never).unwrap();
    assert!(x.scale == 0 && x.worst < 1e-13 && (x.blind || off(&x) < 1e-6));
    let x = polyeig(&a, 4, Options { scale: Some(0), ..ALL }, &never).unwrap();
    assert!(x.blind && x.worst < 1e-14 && off(&x) < 1e-6, "{:e} {:e}", x.worst, off(&x));
    // random ones: hardly any simple root is off without a mark, and none without `blind`
    let mut r = Rng(3);
    let (mut roots, mut wrong) = (0, 0);
    for case in 0..4000 {
        let (n, a, known) = family::apart(&mut r, 25);
        let x = polyeig(&refs(&a), n, Options { left: case % 2 == 0, ..ALL }, &never).unwrap();
        if x.regularity.singular {
            continue;
        }
        for (z, kappa) in known {
            roots += 1;
            let e = x.z.iter().map(|w| (*w - C64::new(z, 0.0)).abs()).fold(f64::INFINITY, f64::min);
            if e > 100.0 * kappa * f64::EPSILON * z.abs() && x.complete && x.worst <= 1e-13 {
                assert!(x.blind, "{case}: {z} off by {e:e}, kappa {kappa:e} {a:?}");
                wrong += 1;
            }
        }
    }
    println!("{roots} roots, {wrong} off with only `blind`");
    assert!(roots > 7000 && wrong < 4, "{roots} {wrong}");
}

/// Random ones of the kind of `lost_without_a_mark`, coefficients from 2^-30 to 2^30. Hardly any eigenvalue is lost without `complete`, `worst`, `singular` or `blind` saying
/// that it can be (2 of 100,000 polynomials: RESULTS.md), nor where P is far enough from singular around it.
#[test]
fn losses_are_marked() {
    let mut r = Rng(1);
    let (mut lost, mut silent, mut clear, mut blind) = (0, 0, 0, 0);
    for case in 0..12000 {
        let k = family::known(&mut r, 30);
        let x = polyeig(&refs(&k.a), k.n, Options { left: case % 2 == 0, ..ALL }, &never).unwrap();
        let gone = family::lost(&k, &x.z);
        let mark = !x.complete || x.worst > 1e-10 || x.regularity.singular;
        silent += (!gone.is_empty() && !mark && !x.blind) as u32;
        lost += !gone.is_empty() as u32;
        clear += (!mark && gone.iter().any(|g| g.2 < 2f64.powi(48))) as u32;
        blind += x.blind as u32;
    }
    println!("{lost} with a lost one, {silent} without any mark, {clear} clear; {blind} blind");
    assert!(lost < 60 && silent < 2 && clear < 2 && (1000..6000).contains(&blind), "{lost} {silent} {clear} {blind}");
}

type P = Vec<i128>;
fn det2(a: &[Vec<f64>]) -> P {
    let e = |i: usize| a.iter().map(|a| a[i] as i128).collect::<P>();
    let mut out = vec![0; 2 * a.len() - 1];
    for (x, y, s) in [(e(0), e(3), 1), (e(1), e(2), -1)] {
        x.iter().enumerate().for_each(|(i, x)| y.iter().enumerate().for_each(|(j, y)| out[i + j] += s * x * y));
    }
    out
}

/// Integer matrices of order 2 times powers of 10, with exact determinants. If |c_k| r^k is larger than the sum of the
/// other |c_i| r^i, exactly k zeros have |z| < r (proof: PROVENANCE.md, `sizes`). A set called complete must have these counts, and nearly all are. Only
/// circles are used where P is well-conditioned, ||P(z)^-1|| sum |z|^i ||A_i|| < 1e8: no small change of P moves an eigenvalue across.
#[test]
fn counts() {
    let mut r = Rng(41);
    let (mut complete, mut marked, mut tested) = (0, 0, 0);
    for case in 0..12000 {
        let (d, e) = (2 + r.below(3), 10f64.powi([5, 6, 7, 8, 9, 10, 12][r.below(7)]));
        let a: Vec<Vec<f64>> = (0..=d)
            .map(|_| {
                let (s, z, top) = (if r.below(3) == 2 { e } else { 1.0 }, r.below(3), 2 + 3 * r.below(2));
                (0..4).map(|_| if r.below(4) < z { 0.0 } else { (r.below(top) as f64 - (top / 3) as f64) * s }).collect()
            })
            .collect();
        let c = det2(&a);
        if c.iter().all(|c| *c == 0) {
            continue;
        }
        let x = match polyeig(&refs(&a), 2, ALL, &never) {
            Ok(x) if !x.regularity.singular => x,
            _ => continue,
        };
        if !x.complete {
            marked += 1;
            continue;
        }
        complete += 1;
        let log: Vec<f64> = c.iter().map(|c| (c.unsigned_abs() as f64).log2()).collect();
        let sizes: Vec<f64> = x.z.iter().map(|z| z.abs().log2()).collect();
        let norms: Vec<f64> = a.iter().map(|a| a.iter().map(|x| x * x).sum::<f64>().sqrt().log2()).collect();
        for l in -100..=100 {
            let top = norms.iter().enumerate().map(|(i, c)| c + (i as f64) * l as f64).fold(f64::NEG_INFINITY, f64::max);
            let t: Vec<f64> = log.iter().enumerate().map(|(i, c)| c + (i as f64) * l as f64).collect();
            let k = (0..t.len()).fold(0, |m, i| if t[i] > t[m] { i } else { m });
            let rest: f64 = (0..t.len()).filter(|i| *i != k).map(|i| (t[i] - t[k]).exp2()).sum();
            // for order 2 the inverse has the norm ||P(z)|| / |det P(z)|
            if rest < 0.01 && 2.0 * (top + 2.0) - t[k] < 1e8f64.log2() {
                assert_eq!(sizes.iter().filter(|s| **s < l as f64).count(), k, "case {case}: {a:?} |z| < 2^{l}: {:?}", x.z);
                tested += 1;
            }
        }
    }
    println!("{complete} complete, {marked} marked, {tested} counts");
    assert!(complete > 8000 && marked * 100 < complete && tested > 700000, "{complete} {marked} {tested}");
}

/// A stretch of sizes that was jumped over left this wrong set unmarked for a while: det P = z (1e9 z^2 - 2e18 z - 1e9).
/// (2e9 has the condition number 1e19.)
#[test]
fn every_stretch_is_tested() {
    let e = 1e9;
    for r in both(&[vec![0., 2. * e, 0., e], vec![-1., 0., 0., 0.], vec![0., 0., e, e], vec![0., 0., -1., 0.]], 2) {
        assert!(!r.complete || r.z[0] == C64::ZERO && is(r.z[1], -0.5 / e, 1e-3) && is(r.z[2], 2.0 * e, 0.5) && r.beta[3..] == [0.0; 3], "{:?}", r.z);
    }
}

/// Of the ordinary kinds hardly any set is marked.
#[test]
fn few_are_marked() {
    let mut r = Rng(42);
    let (mut all, mut marked) = (0, 0);
    for i in 0..3000 {
        let (n, d, real) = (1 + r.below(7), 1 + r.below(4), i % 3 > 0);
        let p = polynomial(&mut r, n, d, i % KINDS, real);
        let x = if real { polyeig(&refs(&reals(&p)), n, ALL, &never) } else { polyeig(&refs(&p), n, ALL, &never) };
        let Ok(x) = x else { continue };
        if !x.regularity.singular {
            all += 1;
            marked += !x.complete as usize;
        }
    }
    println!("{marked} of {all}");
    assert!(all > 2500 && marked < 10, "{marked} of {all}");
}

/// The coefficients asked to be of low rank with too coarse a tolerance: other eigenvalues, and the test says so.
#[test]
fn wrong_ranks() {
    let p: [&[f64]; 3] = [&[1.0, 0.0, 0.0, 1e-3], &[0.5, 0.1, 0.2, 0.3], &[1.0, 0.0, 0.0, 1.0]];
    let r = polyeig(&p, 2, Options { rank_tol: Some(1e-2), ..ALL }, &never).unwrap();
    assert!(r.zeros == 1 && !r.complete && r.misfit > 1.0);
    let r = polyeig(&p, 2, ALL, &never).unwrap();
    assert!(r.complete);
}

/// diag(a, b) + z I: eigenvalues -a, -b. In the scaling 2^g next to a, b can be 0: then so is the eigenvalue. And the four points of the
/// test for singular polynomials can be eigenvalues: then a regular polynomial is called singular, though its eigenvalues are right.
#[test]
fn stated_limits() {
    let r = polyeig(&[&[1e300, 0.0, 0.0, 1e-30], &[1.0, 0.0, 0.0, 1.0]], 2, ALL, &never).unwrap();
    assert!(r.z[0] == C64::ZERO && r.alpha[0] == C64::ZERO && r.z[1] == C64::new(-1e300, 0.0) && r.chordal[0].is_finite() && r.complete);
    let mut c = vec![C64::ONE];
    let roots = [0.4, 1.0, 2.2, 2.9].map(|a: f64| C64::new(a.cos(), a.sin()));
    for u in [1, 2, 0, 3].map(|i| roots[i]) {
        let mut e = vec![C64::ZERO; c.len() + 1];
        for (i, x) in c.iter().enumerate() {
            e[i + 1] += *x;
            e[i] -= *x * u;
        }
        c = e;
    }
    let p: Vec<Vec<C64>> = c.iter().map(|x| vec![*x]).collect();
    let r = polyeig(&refs(&p), 1, ALL, &never).unwrap();
    assert!(r.regularity.singular && r.complete);
    assert!(roots.iter().all(|u| r.z.iter().any(|z| (*z - *u).abs() < 1e-14)));
}
