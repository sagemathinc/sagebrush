//! Permutation groups (engine/algo-groups-permutations), for lib/_packs/groups_permutations.py.

use algohost::*;
use permgroups::{answer, perms, With};

/// What a call may take before it asks for more, beside its arrays.
const FIRST: f64 = 33554432.0;

/// A question of sagebrush_group::ask.  Arrays: the question's name (uint8), and the images of the generators, of a
/// subgroup's generators and of an element, one permutation after the other (uint32, or None).  Numbers: the degree, how
/// many permutations each of the three has, a prime or 0 (its bits from the 32nd on, and the lower 32), and 1 for a symmetric or
/// alternating group by its name.  Result: uint8, "R" and the answer as JSON, or "E" and an error's words.
pub const ASK: Kernel = Kernel {
    name: "permutations",
    what: "A computation with a permutation group",
    need: |_, len| {
        let given: f64 = len.iter().sum();
        Need { work: FIRST + 16.0 * given, largest: 4.0 * given, results: 0.0 }
    },
    run: |call| {
        let [n, gens, sub, element, high, low, natural] = call.numbers()?;
        let what = String::from_utf8(call.u8s(0)?).map_err(|_| HOST)?;
        grows(FIRST + 16.0 * (what.len() as f64 + n * (gens + sub + element)));
        permgroups::on_reserve(|bytes| holds(bytes as f64));
        let mut given = |i: usize, count: f64| Ok::<_, i32>(perms(n as usize, count as usize, &call.u32s_or_none(i)?.unwrap_or_default()));
        let (gens, sub, element) = (given(1, gens)?, given(2, sub)?, given(3, element)?);
        let found = (|| {
            // (a prime of more than 64 bits is none to the engine either)
            let p = (high < 4294967296.0).then_some((high as u64) << 32 | low as u64).filter(|&p| p > 0);
            let with = With { sub: sub?, g: element?.pop(), p, natural: natural != 0.0 };
            answer(&what, n as usize, gens?, with)
        })();
        let (first, text) = match found {
            Ok(text) => ("R", text),
            // (the host knows why, and says it)
            Err(e) if e == permgroups::NO_ROOM => return Err(STOPPED),
            Err(e) => ("E", e),
        };
        let mut reply = Vec::with_capacity(text.len() + 1);
        reply.extend_from_slice(first.as_bytes());
        reply.extend_from_slice(text.as_bytes());
        let length = reply.len();
        call.give(Array::U8(reply), &[length])
    },
};
