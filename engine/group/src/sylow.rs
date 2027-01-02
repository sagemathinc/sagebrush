//! Sylow subgroups.
//!
//! Own method; every step is proved here from Sylow's theorems, the
//! orbit-stabilizer theorem and the fact that a p-group P != 1 has a centre
//! Z(P) != 1.  Write p^a for the largest power of p that divides |G|, and T
//! for a Sylow p-subgroup of G.
//!
//! 1. An orbit whose length is prime to p: by |G| = |orbit| |stabilizer| the
//!    stabilizer's order is divisible by p^a, so its Sylow p-subgroups are
//!    Sylow p-subgroups of G, and G is replaced by the stabilizer.
//!
//! 2. An element z of order p that is central in C: C permutes the cycles of
//!    z (its fixed points are cycles of length 1).  An element k of the
//!    kernel of this action keeps every cycle of z and commutes with z, so
//!    on each cycle it is a power of z there, and k^p = 1; also any two such
//!    k commute.  So the kernel K is an elementary abelian p-group, and if
//!    S/K is a Sylow p-subgroup of C/K then S is one of C.  C/K acts on
//!    fewer points, as z moves at least one cycle of p points: a recursion.
//!
//! 3. Any element z of order p of G (Cauchy) gives by 2 a Sylow p-subgroup S
//!    of C(z), the centralizer of z in G.  If |S| = p^a we are done.
//!
//! 4. If not, some element of order p in the centre of S has a centralizer
//!    whose order is divisible by p^a: S lies in some T (Sylow).  z is in
//!    S, so an element of Z(T) commutes with z and lies in T and C(z); T and
//!    C(z) meet in a p-subgroup of C(z) that contains S, which is S.  So
//!    Z(T) lies in S, and in Z(S), and for z' of order p in Z(T) the group T
//!    lies in C(z').  Random elements of order p of Z(S) are tried; each
//!    whose centralizer has a larger p-part gives a larger S by 2.
//!
//! 5. These may all miss (Z(S) can be large), but S != T is a proper
//!    subgroup of its normalizer in T, so p divides the order of N(S)/S, N(S)
//!    the normalizer of S in G.  An element y of N(S) whose order is a power
//!    of p, outside S, gives the larger p-group <S, y>.  From there 4 and 5
//!    go on; 4's proof needs that S is a Sylow subgroup of some C(z), so
//!    after 5 it is only a try, and 5 always succeeds in the end.
//!
//! Every step makes S larger or stops, the group returned is a p-group by
//! construction, and its order, computed from a proven chain, is compared
//! with p^a at the end.  The random choices have a fixed seed.

use crate::action::Action;
use crate::characters::{central, natural_action, stabilizer_gens};
use crate::embed::few_generators;
use crate::{Group, Perm, Rng};
use num_traits::{One, Zero};
use sagebrush_bigint::BigInt;
use sagebrush_interrupt::check;

/// The largest power of p that divides m (m > 0).
fn p_part(m: &BigInt, p: u64) -> BigInt {
    let p = BigInt::from(p);
    let (mut m, mut q) = (m.clone(), BigInt::one());
    while (&m % &p).is_zero() {
        m = &m / &p;
        q = &q * &p;
    }
    q
}

/// x^k for k >= 0 of any size.
fn power(x: &Perm, k: &BigInt) -> Perm {
    // (each cycle turns by k modulo its length)
    let mut out = vec![0; x.degree()];
    let mut seen = vec![false; x.degree()];
    for a in 0..x.degree() {
        if seen[a] {
            continue;
        }
        let mut cycle = vec![a as u32];
        seen[a] = true;
        let mut b = x.image(a as u32);
        while b as usize != a {
            seen[b as usize] = true;
            cycle.push(b);
            b = x.image(b);
        }
        let turn: usize = (k % &BigInt::from(cycle.len() as u64)).to_string().parse().unwrap_or(0);
        for (i, &c) in cycle.iter().enumerate() {
            out[c as usize] = cycle[(i + turn) % cycle.len()];
        }
    }
    Perm(out)
}

/// The part of x of p-power order: a power of x, and x times it is prime to p.
fn p_element(x: &Perm, p: u64) -> Perm {
    let m = x.order();
    power(x, &(&m / &p_part(&m, p)))
}

/// The power of x of order p, or None if p doesn't divide x's order.
fn of_order_p(x: &Perm, p: u64) -> Option<Perm> {
    let (m, q) = (x.order(), BigInt::from(p));
    (&m % &q).is_zero().then(|| power(x, &(&m / &q)))
}

fn centralizer(g: &Group, z: &Perm) -> Result<Group, String> {
    Group::new(g.n, central(g, z)?)
}

/// A Sylow p-subgroup of c, which has the central element z of order p (2.).
fn over_cycles(c: &Group, z: &Perm, p: u64, rng: &mut Rng) -> Result<Group, String> {
    let (mut class, mut seen, mut m) = (vec![0; c.n], vec![false; c.n], 0);
    for x in 0..c.n as u32 {
        let mut y = x;
        if seen[x as usize] {
            continue;
        }
        while !std::mem::replace(&mut seen[y as usize], true) {
            class[y as usize] = m;
            y = z.image(y);
        }
        m += 1;
    }
    let act = Action::on_classes(c, m as usize, &class)?;
    let above = find(&act.image, p, rng)?;
    act.preimage_group(&above)
}

/// Generators of a Sylow p-subgroup of the symmetric group on n points, or of
/// the alternating group.
///
/// Write n = a_0 + a_1 p + a_2 p^2 + ... with digits a_i < p, and cut the
/// points into a_i runs of length p^i for each i.  On a run of length p^i the
/// permutations that turn p neighbouring parts of length p^(j-1) into one
/// another, for j = 1, ..., i, at the start of the run, generate a group of
/// order p^((p^i - 1)/(p - 1)) (the wreath product, i times, of cyclic
/// groups).  The exponents add up to the sum of floor(n/p^j) over j, which is
/// Legendre's exponent of p in n!.  They are even for p > 2.  For p = 2 the
/// even ones among the products are a subgroup of index 2, generated by
/// Schreier's elements for 1 and one odd generator o: g o^-1 and o g for
/// odd g, and g and o g o^-1 for even g.
fn natural(n: usize, p: usize, alt: bool) -> Vec<Perm> {
    let (mut gens, mut at, mut length) = (vec![], 0, 1);
    while length <= n / p {
        length *= p;
    }
    while length > 0 {
        while n - at >= length {
            let mut part = 1;
            while part < length {
                let mut im: Vec<u32> = (0..n as u32).collect();
                for i in 0..part * p {
                    im[at + i] = (at + (i + part) % (part * p)) as u32;
                }
                gens.push(Perm(im));
                part *= p;
            }
            at += length;
        }
        length /= p;
        if length == 1 {
            break;
        }
    }
    let Some(o) = gens.iter().find(|g| alt && g.sign() < 0).cloned() else { return gens };
    let back = o.inv();
    let both = |g: &Perm| if g.sign() < 0 { [g.mul(&back), o.mul(g)] } else { [g.clone(), o.mul(g).mul(&back)] };
    gens.iter().flat_map(both).filter(|g| !g.is_identity()).collect()
}

fn find(g: &Group, p: u64, rng: &mut Rng) -> Result<Group, String> {
    let mut g = g.clone();
    let full = p_part(&g.order(), p);
    // (1.; each stabilizer has a smaller order)
    while full != g.order() {
        let Some(orbit) = g.orbits().into_iter().find(|o| o.len() > 1 && o.len() as u64 % p != 0) else { break };
        g = g.stabilizer(orbit[0])?;
    }
    if full.is_one() {
        return Ok(Group::trivial(g.n));
    }
    if full == g.order() {
        return Ok(g);
    }
    // (3.)
    let z = loop {
        check();
        if let Some(z) = of_order_p(&g.random(rng), p) {
            break z;
        }
    };
    let mut s = over_cycles(&centralizer(&g, &z)?, &z, p, rng)?;
    let mut order = s.order();
    while order != full {
        // (4.)
        let centre = Group::new(g.n, stabilizer_gens(&s, &s, false)?)?;
        let mut larger = None;
        for _ in 0..50 {
            check();
            let Some(z) = of_order_p(&centre.random(rng), p) else { continue };
            let c = centralizer(&g, &z)?;
            if p_part(&c.order(), p) > order {
                larger = Some(over_cycles(&c, &z, p, rng)?);
                break;
            }
        }
        // (5.)
        s = match larger {
            Some(s) => s,
            None => {
                let few = Group::new(g.n, few_generators(&s)?)?;
                let normalizer = Group::new(g.n, stabilizer_gens(&g, &few, true)?)?;
                loop {
                    check();
                    let y = p_element(&normalizer.random(rng), p);
                    if !s.contains(&y) {
                        let mut gens = few.gens;
                        gens.push(y);
                        break Group::new(g.n, gens)?;
                    }
                }
            }
        };
        order = s.order();
    }
    Ok(s)
}

/// A Sylow p-subgroup of g; p is a prime (the caller's to check).
pub fn sylow(g: &Group, p: u64) -> Result<Group, String> {
    let order = g.order();
    if let Some((alt, _)) = natural_action(g, &order).filter(|_| p <= g.n as u64) {
        let s = Group::new(g.n, natural(g.n, p as usize, alt))?;
        return if s.order() == p_part(&order, p) { Ok(s) } else { Err("the subgroup found is not a Sylow subgroup".into()) };
    }
    let s = find(g, p, &mut Rng::new(0x5110e ^ p))?;
    if s.order() != p_part(&order, p) || !g.contains_group(&s) {
        return Err("the subgroup found is not a Sylow subgroup".into());
    }
    Group::new(g.n, few_generators(&s)?)
}
