//! Gauss, Gauss-Radau and Gauss-Lobatto rules (engine/algo-orthogonal-golub-welsch), for lib/_packs/orthogonal_golub_welsch.py.

use algohost::*;
use quad_golub_welsch::{rule, rule_from_recurrence, Ends, Error, Mass, Rule, Weight};

/// The pack's error, and which entry it is about.
fn code(e: Error) -> i32 {
    use Error::*;
    let (kind, i) = match e {
        Cancelled => return STOPPED,
        TooFew => (0, 0),
        TooMany => (1, 0),
        Length => (2, 0),
        NotFinite(i) => (3, i),
        NotPositive(i) => (4, i),
        Parameter => (5, 0),
        EndPoint => (6, 0),
        Range(i) => (7, i),
        Coincide(i) => (8, i),
        NoConvergence => (9, 0),
    };
    own(kind + 16 * (i as u32).min(1 << 26))
}

fn ends(count: f64, c: f64, d: f64) -> Result<Ends, i32> {
    match count as u32 {
        0 => Ok(Ends::Free),
        1 => Ok(Ends::One(c)),
        2 => Ok(Ends::Two(c, d)),
        _ => Err(HOST),
    }
}

/// 0: the measure's own total mass; 1: weights that add up to 1; 2: the total mass e^log
fn mass(kind: f64, log: f64) -> Result<Mass, i32> {
    match kind as u32 {
        0 => Ok(Mass::Own),
        1 => Ok(Mass::Unit),
        2 => Ok(Mass::Log(log)),
        _ => Err(HOST),
    }
}

fn give(call: &mut Call, r: Rule) -> Result<(), i32> {
    call.give_f64s(r.nodes)?;
    call.give_f64s(r.weights)?;
    call.give_f64s(r.node_tails)?;
    call.give_f64s(r.log_weights)?;
    call.give_f64s(vec![r.log_mass, r.out_of_range as f64, r.mass])
}

// Bytes for each node, by the arrays that are there together (a double-double has 16, a usize up to 8; a list that grows by
// doubling counts three times, as the old one is there while it is copied):
//   the answer: 40 for the nodes as found, 32 for the four results.
//   fact.rs (a named weight, no prescribed node): r and g 32; scaled 80, and 24 while it is made; starting values 16; the
//     states of the nodes 120.  With the answer: 344.  (A symmetric weight has half as many, and its nodes once more.)
//   twist.rs (all others): the 384-bit coefficients 128 and what they become, 32, and 24 for the scaled ones of a
//     recurrence; both directions 160, and 24 while they are made; the reversed matrix 32; starting values 16; the vectors
//     of 8 nodes at a time 384; places, brackets, corrections and sums 150; three lists 72; nodes mirrored 40.  With the
//     answer: 1134.
// The largest array: 8 double-doubles for each node, 128.
fn needed(n: f64, factors: bool) -> Need {
    Need { work: if factors { 360.0 } else { 1150.0 } * n + 4096.0, largest: if factors { 120.0 } else { 128.0 } * n, results: 32.0 * n + 16.0 }
}

/// The rule of a named weight.  No arrays.  Numbers: the weight (0 (1-x)^p (1+x)^q, 1 x^p e^-x, 2 |x|^2p e^-x^2, 3
/// Meixner-Pollaczek with lambda = p and phi = q, 4 (1-x^2)^(p-1/2)), p, q, how many nodes, how many of them are prescribed (0 to 2), these
/// (or 0), and the total mass (`mass`: its kind, its logarithm).
/// Results: nodes, weights, what rounding took from the nodes, the weights' logarithms, [the total mass's logarithm, how
/// many weights are 0, subnormal or infinite, the total mass].
pub const RULE: Kernel = Kernel {
    name: "golub-welsch",
    what: "a Gauss rule",
    need: |x, _| {
        let &[weight, _, _, n, prescribed, ..] = x else { return Need::default() };
        needed(n, weight != 3.0 && prescribed == 0.0)
    },
    run: |call| {
        let [weight, p, q, n, prescribed, c, d, kind, log] = call.numbers()?;
        let weight = match weight as u32 {
            0 => Weight::Jacobi { s: p, t: q },
            1 => Weight::Laguerre { s: p },
            2 => Weight::Hermite { s: p },
            3 => Weight::MeixnerPollaczek { lambda: p, phi: q },
            4 => Weight::Gegenbauer { alpha: p },
            _ => return Err(HOST),
        };
        let r = rule(&weight, n as usize, ends(prescribed, c, d)?, mass(kind, log)?, &mut stop).map_err(code)?;
        give(call, r)
    },
};

/// The rule of a measure given by the recurrence of its monic orthogonal polynomials, q_(j+1) = (x - a_j) q_j - b_j q_(j-1).
/// Arrays: a and b (b_0 the total mass).  Numbers: how many nodes are prescribed, these (or 0), and the total mass, as above.
/// Results: as above.
pub const RECURRENCE: Kernel = Kernel {
    name: "golub-welsch-recurrence",
    what: "a Gauss rule",
    need: |_, len| {
        let &[n, ..] = len else { return Need::default() };
        needed(n, false)
    },
    run: |call| {
        let [prescribed, c, d, kind, log] = call.numbers()?;
        let (a, b) = (call.f64s(0)?, call.f64s(1)?);
        let r = rule_from_recurrence(&a, &b, ends(prescribed, c, d)?, mass(kind, log)?, &mut stop).map_err(code)?;
        give(call, r)
    },
};
