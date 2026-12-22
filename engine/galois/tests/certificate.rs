//! Certificates of Galois groups (cert.rs), checked by the independent checker
//! (check.rs): polynomials whose Galois groups are known from their
//! construction (the expected group is named here, from the construction,
//! and looked up in our tables by its name), and certificates changed on
//! purpose, which the checker must refuse.

use num_traits::{One, Zero};
use sagebrush_bigint::BigInt;
use sagebrush_galois::cert::{Certificate, Chain, Kind, StepProof, Witness};
use sagebrush_galois::{check, galois_group_with, tables, Proof};

fn z(v: &[i128]) -> Vec<BigInt> {
    v.iter().map(|&x| BigInt::from(x)).collect()
}

/// x^n + a x + b
fn trinomial(n: usize, a: i64, b: i64) -> Vec<BigInt> {
    let mut f = vec![BigInt::zero(); n + 1];
    f[0] = BigInt::from(b);
    f[1] += BigInt::from(a);
    f[n] = BigInt::one();
    f
}

/// x^n - a
fn radical(n: usize, a: i64) -> Vec<BigInt> {
    trinomial(n, 0, -a)
}

/// prod (x - 2 cos(2 pi j / p)), j = 1 .. (p-1)/2, p prime: the maximal real
/// subfield of Q(zeta_p), cyclic of degree (p-1)/2.  With x = z + 1/z,
/// Phi_p(z) / z^((p-1)/2) = 1 + sum_j (z^j + z^-j) = 1 + sum_j D_j(x),
/// D_0 = 2, D_1 = x, D_(j+1) = x D_j - D_(j-1).
fn real_cyclotomic(p: usize) -> Vec<BigInt> {
    let h = (p - 1) / 2;
    let mut d0 = vec![BigInt::from(2)];
    let mut d1 = vec![BigInt::zero(), BigInt::one()];
    let mut acc = vec![BigInt::zero(); h + 1];
    acc[0] += BigInt::one();
    for j in 1..=h {
        for (i, c) in d1.iter().enumerate() {
            acc[i] += c;
        }
        if j == h {
            break;
        }
        let mut d2 = vec![BigInt::zero(); d1.len() + 1];
        for (i, c) in d1.iter().enumerate() {
            d2[i + 1] += c;
        }
        for (i, c) in d0.iter().enumerate() {
            d2[i] -= c;
        }
        d0 = d1;
        d1 = d2;
    }
    acc
}

fn powmod(mut b: u64, mut e: u64, m: u64) -> u64 {
    let mut r = 1;
    b %= m;
    while e > 0 {
        if e & 1 == 1 {
            r = r * b % m;
        }
        b = b * b % m;
        e >>= 1;
    }
    r
}

/// The period polynomial prod_i (y - eta_i) of degree d for the prime q (d
/// divides q - 1): eta_i = sum_j zeta_q^(g^(i + d j)), g a primitive root.
/// Its splitting field is the subfield of Q(zeta_q) of degree d: cyclic.
/// (Exact arithmetic in Z[z]/(z^q - 1); a rational element there has all its
/// nonconstant coordinates equal, as 1 + zeta + ... + zeta^(q-1) = 0.)
fn gaussian_periods(q: usize, d: usize) -> Vec<BigInt> {
    let e = (q - 1) / d;
    let qq = q as u64;
    let g = (2..qq).find(|&g| (1..qq - 1).all(|k| (qq - 1) % k != 0 || powmod(g, k, qq) != 1)).unwrap();
    let eta: Vec<Vec<i128>> = (0..d)
        .map(|i| {
            let mut v = vec![0i128; q];
            for j in 0..e {
                v[powmod(g, (i + d * j) as u64, qq) as usize] += 1;
            }
            v
        })
        .collect();
    let mul = |a: &[i128], b: &[i128]| -> Vec<i128> {
        let mut c = vec![0i128; q];
        for i in 0..q {
            if a[i] != 0 {
                for j in 0..q {
                    c[(i + j) % q] += a[i] * b[j];
                }
            }
        }
        c
    };
    let mut poly: Vec<Vec<i128>> = vec![{
        let mut one = vec![0i128; q];
        one[0] = 1;
        one
    }];
    for et in &eta {
        let mut np = vec![vec![0i128; q]; poly.len() + 1];
        for (i, c) in poly.iter().enumerate() {
            for t in 0..q {
                np[i + 1][t] += c[t];
            }
            let pr = mul(c, et);
            for t in 0..q {
                np[i][t] -= pr[t];
            }
        }
        poly = np;
    }
    poly.iter()
        .map(|v| {
            assert!(v[1..].iter().all(|&x| x == v[1]), "a period polynomial coefficient is not rational");
            BigInt::from(v[0] - v[1])
        })
        .collect()
}

/// k of the transitive group of degree n with this name in our tables.
fn by_name(n: usize, name: &str) -> usize {
    let g = tables::transitive_groups(n);
    let k: Vec<usize> = (0..g.len()).filter(|&i| g[i].name == name).collect();
    assert_eq!(k.len(), 1, "{} names {} groups of degree {}", name, k.len(), n);
    k[0] + 1
}

/// Proof::Always: the expected group, proven, with a certificate the checker
/// accepts (again, here).
fn certified(f: &[BigInt], name: &str) -> Certificate {
    let n = f.len() - 1;
    let g = galois_group_with(f, Proof::Always).unwrap_or_else(|e| panic!("{}: {}", name, e));
    assert_eq!(g.number, by_name(n, name), "{}: got {} ({:?})", name, g.label(), g.log);
    assert!(g.proven, "{}: {:?}", name, g.log);
    let c = g.certificate.unwrap_or_else(|| panic!("{}: no certificate", name));
    assert_eq!((c.n, c.k), (n, g.number));
    check::check(f, &c).unwrap_or_else(|e| panic!("{}: {}", name, e));
    c
}

/// The same, the group given by its label nTk.
fn certified_as(f: &[BigInt], label: &str) -> Certificate {
    let (n, k) = label.split_once('T').map(|(a, b)| (a.parse::<usize>().unwrap(), b.parse::<usize>().unwrap())).unwrap();
    certified(f, &tables::transitive_groups(n)[k - 1].name)
}

fn chain(c: &mut Certificate) -> &mut Chain {
    match &mut c.kind {
        Kind::Chain(ch) => ch,
        Kind::Unique { .. } => panic!("not a chain"),
    }
}

fn refused(f: &[BigInt], c: &Certificate, what: &str) {
    assert!(check::check(f, c).is_err(), "the checker accepted {}", what);
}

fn m23(i: usize) -> Vec<BigInt> {
    let line = include_str!("data/m23.txt").lines().filter(|l| !l.starts_with('#')).nth(i).unwrap();
    line.split_whitespace().nth(2).unwrap().split(',').map(|c| c.parse().unwrap()).collect()
}

/// The M23 polynomials of Huang, Jackson, Lee, Poonen, Pries and Zhang, "The
/// Mathieu group M23 is a Galois group over Q" (arXiv:2608.08538), Examples
/// 1.1 and 3.4: proven through A23 > M23 (index 1.3e15) by the 253 heptads
/// of the Steiner system S(4,7,23).
#[test]
fn m23_is_proven_by_the_heptads() {
    for i in 0..2 {
        let f = m23(i);
        let c = certified(&f, "M(23)");
        let mut c2 = c.clone();
        let ch = chain(&mut c2);
        assert!(ch.alternating);
        assert_eq!(ch.steps.len(), 1);
        match &ch.steps[0].proof {
            StepProof::Orbit(o) => assert_eq!((o.h.len() - 1, o.set.len()), (253, 7)),
            StepProof::Value(_) => panic!("A23 > M23 by an integral value"),
        }
    }
}

/// S23: x^23 - x - 1 (Osada, "The Galois groups of the polynomials
/// X^n + aX^l + b", J. Number Theory 25 (1987): S_n for x^n - x - 1).
/// A23: x^23 - 13248 x + 12672 = x^23 - 23 t^2 x + 22 t^2 with t = 24: its
/// discriminant 23^23 22^22 t^44 (t^2 - 1) is a square since t^2 - 23 * 5^2 = 1
/// (Pell), and Gal(f) contains a p-cycle with p <= 20 (a power of a Frobenius
/// element, found below), so it contains A23 (Jordan; f is irreducible as a
/// Frobenius is a 23-cycle): Gal(f) = A23.
#[test]
fn degree_23_alternating_and_symmetric() {
    certified(&trinomial(23, -1, -1), "S23");
    let f = trinomial(23, -13248, 12672);
    // the discriminant of x^n + a x + b: (-1)^(n(n-1)/2) (n^n b^(n-1) + (1-n)^(n-1) a^n)
    let (a, b) = (BigInt::from(-13248), BigInt::from(12672));
    let disc = -(BigInt::from(23).pow(23) * b.pow(22) + BigInt::from(22).pow(22) * a.pow(23));
    let r = disc.sqrt();
    assert_eq!(&r * &r, disc);
    let (mut cycle23, mut prime_cycle) = (false, false);
    let mut p = 2u64;
    while !(cycle23 && prime_cycle) {
        p += 1;
        if (2..p).take_while(|d| d * d <= p).any(|d| p % d == 0) || (&disc % BigInt::from(p)).is_zero() {
            continue;
        }
        let t: Vec<usize> = sagebrush_poly::factor_mod(&f, p).iter().map(|(h, _)| h.len() - 1).collect();
        cycle23 |= t == vec![23];
        // one cycle of a prime length q <= 20, the others of lengths prime to q
        prime_cycle |= t.iter().any(|&q| q >= 2 && q <= 20 && (2..q).all(|d| q % d != 0) && t.iter().filter(|&&l| l % q == 0).count() == 1);
    }
    certified(&f, "A23");
}

/// x^p - 2 for a prime p: Gal = AGL(1,p) = p:(p-1) (Q(zeta_p, 2^(1/p)) has
/// degree p (p-1)); the real cyclotomic field of Q(zeta_47): C23.
#[test]
fn degree_23_affine_and_cyclic() {
    certified(&radical(23, 2), "AGL(1,23)");
    certified(&real_cyclotomic(47), "C(23)");
}

/// Bosman, "A polynomial with Galois group SL_2(F_16)", LMS J. Comput.
/// Math. 10 (2007) (arXiv:math/0701442), Proposition 1: PSL(2,16) = 17T6;
/// and the radical and cyclic cases of degrees 17 and 19.
#[test]
fn degrees_17_and_19() {
    let c = certified(&z(&[-1, -3, 0, -4, -12, 24, -12, -28, 90, -74, 0, 116, -132, 72, -28, 12, -5, 1]), "L(17)=PSL(2,16)");
    // A17 > PSL(2,16):4 by the 68 sublines PG(1,4) of PG(1,16)
    let mut c2 = c.clone();
    assert!(matches!(&chain(&mut c2).steps[0].proof, StepProof::Orbit(o) if o.h.len() - 1 == 68 && o.set.len() == 5));
    certified(&radical(17, 2), "F_272(17)=17:16");
    certified(&gaussian_periods(103, 17), "C(17)=17");
    certified(&radical(19, 2), "F_342(19)=19:18");
    certified(&gaussian_periods(191, 19), "C(19)=19");
}

/// Malle, "Multi-parameter polynomials with given Galois group", J. Symbolic
/// Comput. 30 (2000), sections 8-11: the totally real M12, M11, L2(11),
/// Aut(S6), PGL2(9) and M10 polynomials printed there, and specializations of
/// the L3(3) (Theorem 11.1, a = t = 1) and 3^2.GL2(3), 3^2.SL2(3) families
/// (Theorem 7.1 with a = 5, t = 3; Corollary 7.2 with u = v = 1).
#[test]
fn degrees_9_to_13_from_malle() {
    certified(&z(&[632319724608, 19295198208, -114286943232, -247374336, 4128059232, 0, -56221440, 0, 346060, 0, -968, 0, 1]), "M(12)");
    certified(&z(&[-3422014984884, -789230330881, 3011149862548, 177164975493, -53992425120, -3982035456, 88565592, 8989656, -17700, -5541, -4, 1]), "M(11)");
    certified(&z(&[579, -847, -1586, 1805, 1574, -1010, -562, 237, 81, -25, -4, 1]), "L(11)=PSL(2,11)(11)");
    certified(&z(&[-2268, 6264, 17620, -60064, 54884, -20104, 1996, 496, -103, -2, 1]), "L(10).2^2=P|L(2,9)");
    certified(&z(&[-6352506, -90370476, 25004806, 15578336, -2892220, -481480, 83644, 2224, -535, -2, 1]), "L(10):2=PGL(2,9)");
    certified(&z(&[-168650, -517760, -605514, -316260, -50757, 15186, 5397, -60, -129, -2, 1]), "M(10)=L(10)'2");
    certified(&malle_l33(1, 1), "L(13)=PSL(3,3)");
    certified(&z(&[15625, -21375, 891, 7143, -522, -954, -60, 36, 9, 1]), "E(9):2S_4");
    certified(&z(&[531441, -2329155, 5946696, -14229432, 21027762, 3087882, -14817600, 7606368, -1563051, 117649]), "E(9):2A_4");
    certified(&radical(13, 2), "F_156(13)=13:12");
    certified(&gaussian_periods(53, 13), "C(13)=13");
    certified(&radical(11, 2), "F_110(11)=11:10");
}

/// Malle's x p1^2 p2 - t q1^4 q2^2 (Theorem 11.1), group L3(3).
fn malle_l33(a: i128, t: i128) -> Vec<BigInt> {
    fn mul(x: &[i128], y: &[i128]) -> Vec<i128> {
        let mut c = vec![0i128; x.len() + y.len() - 1];
        for (i, u) in x.iter().enumerate() {
            for (j, v) in y.iter().enumerate() {
                c[i + j] += u * v;
            }
        }
        c
    }
    let b = a * a - 2 * a + 9;
    let p1 = [72 * a * (a * a - 2 * a + 3) * b * b, 4 * (10 * a * a - 5 * a + 9) * b * b, 6 * a * (a * a + 11) * b, 3 * (a + 1) * b, 1];
    let p2 = [32 * a * a * a * (a - 2) * (a * a - 2 * a + 3) * b * b, 4 * a * a * (3 * a * a * a - 5 * a * a + 13 * a - 27) * b * b, 12 * a * (a * a - 3) * b * b, (a + 3) * (3 * a * a + 2 * a - 9) * b, 4 * a * a];
    let q1 = [4 * a * b, 2 * b, 1];
    let q2 = [4 * a * (a - 2) * b, (a - 1) * b, 1];
    let left = mul(&[0, 1], &mul(&mul(&p1, &p1), &p2));
    let q14 = mul(&mul(&q1, &q1), &mul(&q1, &q1));
    let right = mul(&q14, &mul(&q2, &q2));
    z(&(0..left.len()).map(|i| left[i] - t * right.get(i).copied().unwrap_or(0)).collect::<Vec<_>>())
}

/// Every step by the factorization certificate (the test switch), small
/// indices included: unramified degrees D > 1, and roots told apart only at
/// a precision J > 1 when F_q is small.
#[test]
fn forced_orbit_certificates() {
    sagebrush_galois::force_orbit_steps(true);
    let mut high = false;
    let cases: Vec<Vec<BigInt>> = vec![radical(8, 2), radical(9, 2), radical(12, 3), real_cyclotomic(13), real_cyclotomic(23), z(&[1, 0, 0, 0, -2, 0, 0, 0, -1, 0, 0, 0, 1])];
    for f in &cases {
        let g = galois_group_with(f, Proof::Always).unwrap();
        assert!(g.proven);
        let mut c = g.certificate.unwrap();
        check::check(f, &c).unwrap();
        if let Kind::Chain(ch) = &mut c.kind {
            high |= ch.steps.iter().any(|s| matches!(&s.proof, StepProof::Orbit(o) if o.precision > 1));
        }
    }
    sagebrush_galois::force_orbit_steps(false);
    assert!(high, "no certificate needed a precision above 1");
}

/// Proof::WhenCheap proves a huge-index step by the certificate too, when
/// the certificate fits its budget: A17 > PSL(2,16):4 (index 1.1e10), whose
/// certificate costs less than the descent.
#[test]
fn when_cheap_certifies_unproven_steps() {
    let f = z(&[-1, -3, 0, -4, -12, 24, -12, -28, 90, -74, 0, 116, -132, 72, -28, 12, -5, 1]);
    let g = galois_group_with(&f, Proof::WhenCheap).unwrap();
    assert_eq!(g.label(), "17T6");
    assert!(g.proven && g.certificate.is_some(), "{:?}", g.log);
    // and Proof::Never stays unproven, without a certificate
    let g = galois_group_with(&f, Proof::Never).unwrap();
    assert!(!g.proven && g.certificate.is_none());
}

/// Over its budget (4 times the descent's work, in meter units), Proof::
/// WhenCheap skips the certificate: M23's costs about 12 times its descent.
/// The same group, unproven, and the log says why; Proof::Always proves it.
/// Without the budget (the test switch: the mutant), WhenCheap proves it.
#[test]
fn when_cheap_skips_a_certificate_over_its_budget() {
    let f = m23(0);
    let g = galois_group_with(&f, Proof::WhenCheap).unwrap();
    assert_eq!(g.label(), "23T5");
    assert!(!g.proven && g.certificate.is_none(), "{:?}", g.log);
    assert!(g.log.iter().any(|l| l.starts_with("certificate skipped: over the WhenCheap budget")), "{:?}", g.log);
    let a = galois_group_with(&f, Proof::Always).unwrap();
    assert_eq!(a.label(), "23T5");
    assert!(a.proven && a.certificate.is_some(), "{:?}", a.log);
    sagebrush_galois::when_cheap_budget(false);
    let u = galois_group_with(&f, Proof::WhenCheap);
    sagebrush_galois::when_cheap_budget(true);
    let u = u.unwrap();
    assert_eq!(u.label(), "23T5");
    assert!(u.proven && u.certificate.is_some(), "{:?}", u.log);
}

// ------------------------------------------------------------------ mutants

/// The M23 certificate with one claim changed at a time: each is refused.
#[test]
fn mutants_of_the_m23_certificate_are_refused() {
    let f = m23(0);
    let c = certified(&f, "M(23)");
    let orbit = |c: &mut Certificate| -> sagebrush_galois::cert::OrbitProof {
        match &chain(c).steps[0].proof {
            StepProof::Orbit(o) => o.clone(),
            _ => unreachable!(),
        }
    };
    let set_orbit = |c: &mut Certificate, o: sagebrush_galois::cert::OrbitProof| chain(c).steps[0].proof = StepProof::Orbit(o);
    // a resolvent coefficient: h, a coefficient of the factor G, of the cofactor Q
    for (part, j) in [(0, 0), (0, 100), (1, 7), (2, 3)] {
        let mut m = c.clone();
        let mut o = orbit(&mut m);
        match part {
            0 => o.h[j] += 1,
            1 => o.g[3][j] -= 1,
            _ => o.q[11][j] += 1,
        }
        set_orbit(&mut m, o);
        refused(&f, &m, &format!("a changed coefficient (part {}, {})", part, j));
    }
    // h of the wrong degree (a set dropped), another set S_0, another T
    let mut m = c.clone();
    let mut o = orbit(&mut m);
    o.set[0] = (0..23).find(|x| !o.set.contains(x)).unwrap();
    set_orbit(&mut m, o);
    refused(&f, &m, "another set");
    let mut m = c.clone();
    let mut o = orbit(&mut m);
    o.tschirnhausen = vec![BigInt::from(1), BigInt::from(1)];
    set_orbit(&mut m, o);
    refused(&f, &m, "another Tschirnhausen transformation");
    // the numbering: two roots swapped, a root changed
    let mut m = c.clone();
    chain(&mut m).numbering.roots.swap(0, 5);
    refused(&f, &m, "two roots swapped");
    let mut m = c.clone();
    let ch = chain(&mut m);
    let p = ch.numbering.p;
    ch.numbering.roots[3][0] = (ch.numbering.roots[3][0] + 1) % p;
    refused(&f, &m, "a changed root");
    // the claim: another group, the step dropped, the chain from S23
    let mut m = c.clone();
    m.k = 6;
    refused(&f, &m, "the claim A23");
    let mut m = c.clone();
    chain(&mut m).steps.clear();
    refused(&f, &m, "no step");
    let mut m = c.clone();
    chain(&mut m).alternating = false;
    refused(&f, &m, "a chain from S23");
    // a missing maximal subgroup (23:11), an extra one
    let mut m = c.clone();
    chain(&mut m).witnesses.clear();
    refused(&f, &m, "a missing maximal subgroup");
    let mut m = c.clone();
    let w = chain(&mut m).witnesses[0].clone();
    chain(&mut m).witnesses.push(w);
    refused(&f, &m, "an extra witness");
    // a Frobenius witness from a wrong prime: one whose cycle type 23:11 has
    // (a 23-cycle, or two 11-cycles), and one dividing the discriminant
    let wrong = (3u64..)
        .filter(|&p| (2..p).take_while(|d| d * d <= p).all(|d| p % d != 0))
        .find(|&p| {
            let t: Vec<usize> = sagebrush_poly::factor_mod(&f, p).iter().map(|(h, _)| h.len() - 1).collect();
            t.len() == 1 || (t.len() == 3 && t.contains(&11))
        })
        .unwrap();
    for prime in [wrong, 2, 3] {
        let mut m = c.clone();
        chain(&mut m).witnesses[0] = Witness::Frobenius { prime };
        refused(&f, &m, &format!("a Frobenius witness at {}", prime));
        // (the refusal names the maximal subgroup)
        assert!(check::check(&f, &m).unwrap_err().contains("maximal subgroup 0"));
    }
    let mut m = c.clone();
    chain(&mut m).witnesses[0] = Witness::Parity;
    refused(&f, &m, "a parity witness (the discriminant is a square)");
}

/// M12 has seven maximal transitive subgroups: a witness moved to another
/// one, which it does not rule out, is refused; and a step's integral value
/// changed (PSL(2,16): two steps of index 2).
#[test]
fn mutants_of_witnesses_and_values_are_refused() {
    let f = z(&[632319724608, 19295198208, -114286943232, -247374336, 4128059232, 0, -56221440, 0, 346060, 0, -968, 0, 1]);
    let c = certified(&f, "M(12)");
    let groups = tables::transitive_groups(12);
    let fin = &groups[c.k - 1];
    let mut tried = 0;
    let mut c2 = c.clone();
    let ws = chain(&mut c2).witnesses.clone();
    for (i, w) in ws.iter().enumerate() {
        let Witness::Frobenius { prime } = w else { continue };
        let t: Vec<usize> = {
            let mut t: Vec<usize> = sagebrush_poly::factor_mod(&f, *prime).iter().map(|(h, _)| h.len() - 1).collect();
            t.sort_unstable_by(|a, b| b.cmp(a));
            t
        };
        for j in 0..ws.len() {
            // a subgroup with that cycle type: the witness does not rule it out
            if j != i && groups[fin.maximal[j].0 - 1].has_type(&t) {
                let mut m = c.clone();
                chain(&mut m).witnesses[j] = w.clone();
                refused(&f, &m, "a witness attached to the wrong maximal subgroup");
                tried += 1;
            }
        }
    }
    assert!(tried > 0);
    let f = z(&[-1, -3, 0, -4, -12, 24, -12, -28, 90, -74, 0, 116, -132, 72, -28, 12, -5, 1]);
    let c = certified(&f, "L(17)=PSL(2,16)");
    let mut values = 0;
    for s in 0..chain(&mut c.clone()).steps.len() {
        let mut m = c.clone();
        if let StepProof::Value(v) = &mut chain(&mut m).steps[s].proof {
            v.value += 1;
            refused(&f, &m, "a changed integral value");
            values += 1;
        }
    }
    assert!(values > 0);
}

/// A group with a maximal subgroup of the same cycle types (no Frobenius
/// element can rule it out): its witness is the values of an invariant; that
/// subgroup's witness swapped with a Frobenius witness of another one is
/// refused.  And an elimination certificate short of its primes is refused.
#[test]
fn values_witnesses_and_eliminations() {
    let f = z(&[1, 0, 0, 0, -2, 0, 0, 0, -1, 0, 0, 0, 1]);
    let g = galois_group_with(&f, Proof::Always).unwrap();
    let mut c = g.certificate.unwrap();
    check::check(&f, &c).unwrap();
    let ws = chain(&mut c).witnesses.clone();
    let i = ws.iter().position(|w| matches!(w, Witness::Values { .. })).expect("a values witness");
    let mut swapped = 0;
    for j in 0..ws.len() {
        // (a Frobenius witness for the subgroup with every cycle type of f)
        if j != i && matches!(ws[j], Witness::Frobenius { .. }) {
            let mut m = c.clone();
            chain(&mut m).witnesses.swap(i, j);
            refused(&f, &m, "a witness moved to the subgroup with the same cycle types");
            swapped += 1;
        }
    }
    assert!(swapped > 0);
    // the elimination certificates of S23 and A23, a prime dropped
    for f in [trinomial(23, -1, -1), trinomial(23, -13248, 12672)] {
        let g = galois_group_with(&f, Proof::Always).unwrap();
        let mut c = g.certificate.unwrap();
        check::check(&f, &c).unwrap();
        if let Kind::Unique { primes } = &mut c.kind {
            primes.clear();
            refused(&f, &c, "an elimination without its primes");
        }
    }
}

/// A polynomial with a repeated factor is refused at once (no prime has a
/// squarefree reduction: the cycle types would be searched for forever).
#[test]
fn non_squarefree_polynomials_are_refused() {
    // (x^4 - x - 1)^2 and x^8
    let square = z(&[1, 2, 1, 0, -2, -2, 0, 0, 1]);
    let x8 = z(&[0, 0, 0, 0, 0, 0, 0, 0, 1]);
    for f in [square, x8] {
        let c = Certificate { n: 8, k: 50, kind: Kind::Unique { primes: vec![3, 5, 7] } };
        let e = check::check(&f, &c).unwrap_err();
        assert!(e.contains("squarefree"), "{}", e);
    }
}

/// A numbering at a prime above 2^62 (no word arithmetic mod p) with a step
/// proven by its integral value: x^3 - 3x + 1 (Gal = A3), S3 > A3 by the
/// product (x0 - x1)(x1 - x2)(x0 - x2), whose square is disc = 81.  One sign
/// of the value is right for these roots: accepted; the other is refused;
/// neither panics.
#[test]
fn a_numbering_prime_above_two_to_the_62() {
    use sagebrush_galois::cert::{Chain, Invariant, Numbering, Step, ValueProof};
    let f = z(&[1, -3, 0, 1]);
    let p = 4611686018427388081u64;
    let roots = [59587881266790760u64, 1825588989112092167, 2726509148048505154];
    let cert = |value: i64| Certificate {
        n: 3,
        k: 1,
        kind: Kind::Chain(Chain {
            numbering: Numbering { p, modulus: vec![0, 1], roots: roots.iter().map(|&r| vec![r]).collect() },
            alternating: false,
            steps: vec![Step { maximal: 0, proof: StepProof::Value(ValueProof { invariant: Invariant::Product(vec![(vec![0], vec![1])]), tschirnhausen: z(&[0, 1]), value: BigInt::from(value) }) }],
            witnesses: vec![],
        }),
    };
    let results: Vec<bool> = [9, -9].iter().map(|&v| check::check(&f, &cert(v)).is_ok()).collect();
    assert_eq!(results.iter().filter(|&&ok| ok).count(), 1, "{:?}", results);
}

/// The checker is independent of the solver: it imports the tables, the
/// certificate types, and the integer, word-modulus, group and (for its
/// irreducibility fallback) polynomial crates, nothing else.
#[test]
fn the_checker_does_not_use_the_solver() {
    // (the checker's code: its unit tests, at the end, aside)
    let src = include_str!("../src/check.rs");
    let src = src.split("\n#[cfg(test)]\nmod tests {").next().unwrap();
    assert!(src.len() + 4000 > include_str!("../src/check.rs").len() / 2 && src.contains("fn identity("), "the split kept the checker");
    for line in src.lines().map(str::trim) {
        if let Some(path) = line.strip_prefix("use ") {
            let ok = ["crate::cert::", "crate::tables::", "num_integer::", "num_traits::", "sagebrush_bigint::", "sagebrush_group::", "std::"].iter().any(|p| path.starts_with(p));
            assert!(ok, "check.rs imports {}", path);
        }
        assert!(!line.contains("super::") && !line.contains("crate::fq") && !line.contains("crate::zq") && !line.contains("crate::prove") && !line.contains("crate::kron"), "check.rs refers to the solver: {}", line);
        // (inline paths into the crate: the certificate, the tables and the work meter, which
        // counts and polls the WhenCheap budget: it can stop a check, never pass one)
        for (i, _) in line.match_indices("crate::") {
            let name: String = line[i + 7..].chars().take_while(|c| c.is_alphanumeric() || *c == '_').collect();
            assert!(["cert", "tables", "meter"].contains(&name.as_str()), "check.rs refers to crate::{}", name);
        }
    }
    // and its paths into other crates
    for (i, _) in src.match_indices("sagebrush_") {
        let rest = &src[i..];
        let name: String = rest.chars().take_while(|c| c.is_alphanumeric() || *c == '_').collect();
        assert!(["sagebrush_bigint", "sagebrush_group", "sagebrush_poly", "sagebrush_interrupt", "sagebrush_ledger"].contains(&name.as_str()), "check.rs uses {}", name);
    }
}

// ------------------------------------------------------------------ regressions

/// x^n - a for a huge a: the roots near 2^1024 put the orbit certificate's
/// bound (2^(log2 |theta|)) past a float's range, and its precision past
/// u64 once wrapped (a wrong h, refused; with overflow checks, a panic).
/// The bound is computed in log2 now; both are proven by a checked
/// certificate, as their steps were proven before certificates.
#[test]
fn huge_coefficients_are_proven() {
    let big = |n: usize, e: u32| -> Vec<BigInt> {
        let mut f = vec![BigInt::zero(); n + 1];
        f[0] = -BigInt::from(2).pow(e);
        f[n] = BigInt::one();
        f
    };
    certified_as(&big(10, 2051), "10T5");
    certified_as(&big(8, 8193), "8T8");
    // and by default, as before certificates
    let g = galois_group_with(&big(10, 2051), Proof::WhenCheap).unwrap();
    assert_eq!(g.label(), "10T5");
    assert!(g.proven, "{:?}", g.log);
}

/// A numbering's modulus must be monic of its exact degree, and the roots
/// must have that many coordinates: anything else is refused, never a panic
/// or an acceptance (x^2 - 2 at p = 7, its roots 3 and 4).
#[test]
fn malformed_moduli_are_refused() {
    let f = z(&[-2, 0, 1]);
    let cert = |modulus: Vec<u64>, roots: Vec<Vec<u64>>| Certificate {
        n: 2,
        k: 1,
        kind: Kind::Chain(Chain { numbering: sagebrush_galois::cert::Numbering { p: 7, modulus, roots }, alternating: false, steps: vec![], witnesses: vec![] }),
    };
    check::check(&f, &cert(vec![0, 1], vec![vec![3], vec![4]])).unwrap();
    for (modulus, roots) in [(vec![], vec![vec![3], vec![4]]), (vec![0, 0], vec![vec![3], vec![4]]), (vec![0, 1, 0], vec![vec![3, 0], vec![4, 0]]), (vec![0, 1, 0], vec![vec![3], vec![4]]), (vec![0, 2], vec![vec![3], vec![4]]), (vec![0, 1], vec![vec![3, 0], vec![4, 0]])] {
        let what = format!("the modulus {:?} with the roots {:?}", modulus, roots);
        refused(&f, &cert(modulus, roots), &what);
    }
}

/// What the orbit certificate proves: the roots of h are matched with the
/// sets S by Hensel lifts of theta_S = sum_{i in S} T(r_i) mod p^J, not
/// h = prod (y - theta_S).  So T is only an aid to tell the roots apart: x^10
/// - 2's first orbit has J = 1, and T + p passes (the same residues), while
/// T + 1 (sums shifted by k) is refused.
#[test]
fn the_tschirnhausen_map_only_tells_the_roots_apart() {
    let f = radical(10, 2);
    let c = certified_as(&f, "10T5");
    let mut c2 = c.clone();
    let p = chain(&mut c2).numbering.p;
    let (si, o) = chain(&mut c2).steps.iter().enumerate().find_map(|(i, s)| match &s.proof {
        StepProof::Orbit(o) => Some((i, o.clone())),
        _ => None,
    }).expect("an orbit step");
    assert_eq!(o.precision, 1);
    for (shift, ok) in [(BigInt::from(p), true), (BigInt::one(), false)] {
        let mut m = c.clone();
        if let StepProof::Orbit(o) = &mut chain(&mut m).steps[si].proof {
            o.tschirnhausen[0] += &shift;
        }
        assert_eq!(check::check(&f, &m).is_ok(), ok, "T + {}", shift);
    }
}

/// Proof::WhenCheap keeps every proof the descent had before certificates:
/// x^12 - 3's certificate is over the budget, and the descent proves each of
/// its steps itself (each value an integer at its precision), so 12T13 is
/// proven, without a certificate; M23's huge step has no such proof.
#[test]
fn when_cheap_keeps_the_descents_own_proofs() {
    let mut f = vec![BigInt::zero(); 13];
    f[0] = BigInt::from(-3);
    f[12] = BigInt::one();
    let g = galois_group_with(&f, Proof::WhenCheap).unwrap();
    assert_eq!(g.label(), "12T13");
    assert!(g.proven && g.certificate.is_none(), "{:?}", g.log);
    assert!(g.log.iter().any(|l| l.starts_with("certificate skipped: over the WhenCheap budget")), "{:?}", g.log);
    assert!(g.log.iter().any(|l| l.starts_with("proven by the descent")), "{:?}", g.log);
    // Proof::Always gives its certificate
    let a = galois_group_with(&f, Proof::Always).unwrap();
    assert!(a.proven && a.certificate.is_some(), "{:?}", a.log);
}

/// Proof::Always returns a checked certificate whatever the degree: 1T1 and
/// 2T1 (no Frobenius needed) included.
#[test]
fn always_certifies_degrees_one_and_two() {
    for (f, label) in [(z(&[-2, 1]), "1T1"), (z(&[-2, 0, 1]), "2T1")] {
        let g = galois_group_with(&f, Proof::Always).unwrap();
        assert_eq!(g.label(), label);
        let c = g.certificate.unwrap_or_else(|| panic!("{}: no certificate", label));
        assert!(g.proven);
        check::check(&f, &c).unwrap();
        assert_eq!(c.summary(), format!("{}: the only transitive group of degree {}", label, &label[..1]));
    }
}

/// Degree 3 has two transitive groups (3T1 = A3, 3T2 = S3): a certificate the
/// discriminant's parity alone decides must not claim uniqueness in its degree.
#[test]
fn cubic_certificates_do_not_claim_uniqueness() {
    for (f, label) in [(z(&[-2, 0, 0, 1]), "3T2"), (z(&[1, -3, 0, 1]), "3T1")] {
        let g = galois_group_with(&f, Proof::Always).unwrap();
        assert_eq!(g.label(), label);
        let c = g.certificate.unwrap_or_else(|| panic!("{}: no certificate", label));
        assert!(g.proven);
        check::check(&f, &c).unwrap();
        let s = c.summary();
        assert!(!s.contains("the only transitive group"), "{}: {}", label, s);
        assert!(s.starts_with(label), "{}: {}", label, s);
    }
}
