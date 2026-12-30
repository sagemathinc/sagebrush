//! Homology over Z and Z/p.

use crate::complex::{columns, Complex};
use crate::modp::{echelon, is_prime, Field};
use crate::nat::Nat;
use crate::reduce::reduce;
use crate::smith::{nat_words, smith};
use crate::{Ctx, Error, Result};

/// The coefficient ring.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Coeff {
    Z,
    /// Z/p, p prime.
    Fp(u64),
}

/// Z^rank + Z/t_1 + .. + Z/t_s with 1 < t_1 | t_2 | .. | t_s; over Z/p a
/// vector space of dimension `rank`.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Group {
    pub rank: u64,
    pub torsion: Vec<Nat>,
}

/// groups[i] is the homology in degree lowest + i, up to the dimension.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Homology {
    pub lowest: i32,
    pub groups: Vec<Group>,
}

impl Homology {
    /// The group in degree k: zero outside the list.
    pub fn group(&self, k: i32) -> Group {
        let i = k as i64 - self.lowest as i64;
        usize::try_from(i).ok().and_then(|i| self.groups.get(i)).cloned().unwrap_or_default()
    }
}

impl Complex {
    /// The homology groups in all degrees up to the dimension.
    pub fn homology(&self, coeff: Coeff, reduced: bool, ctx: &mut Ctx) -> Result<Homology> {
        ctx.start()?;
        if let Coeff::Fp(p) = coeff {
            if !is_prime(p) {
                return Err(Error::NotPrime(p));
            }
        }
        let lowest = if reduced { -1 } else { 0 };
        let levels = self.levels(ctx, 0)?;
        // C_-1, with the empty face; then C_0, C_1, ..
        let mut dims: Vec<u64> = if self.is_void() { vec![] } else { vec![1] };
        dims.extend(levels.iter().map(|l| l.len() as u64));
        // ranks[i], torsion[i]: of the map from C_(i-1) to C_(i-2)
        let mut ranks = vec![0u64; dims.len() + 1];
        let mut torsion: Vec<Vec<Nat>> = vec![vec![]; dims.len() + 1];
        if let Some(r) = ranks[..dims.len()].get_mut(1) {
            *r = 1; // C_0 -> C_-1 is onto
        }
        // From the top down: the pivot rows of a map are columns that the next
        // one can do without (SPEC.md 3.3).
        let mut mark = ctx.used;
        let mut pivots: Vec<u32> = vec![];
        for (i, w) in levels.windows(2).enumerate().rev() {
            let (low, high) = (&w[0], &w[1]);
            let mut skip = ctx.filled(high.len(), false)?;
            for &p in &pivots {
                skip[p as usize] = true;
                ctx.tick(1)?;
            }
            let cols = columns(ctx, low, high, &skip)?;
            let r = reduce(ctx, low.len(), cols)?;
            let (rank, factors) = match coeff {
                Coeff::Z => smith(ctx, &r.rest)?,
                Coeff::Fp(p) => {
                    let mut rank = 0;
                    for m in &r.rest {
                        let mark = ctx.used;
                        rank += echelon(ctx, &Field::new(p), m)?.cols.len();
                        ctx.reset(mark);
                    }
                    (rank, vec![])
                }
            };
            // (levels[i] spans C_i, and dims starts at C_-1)
            ranks[i + 2] = (r.pivots.len() + rank) as u64;
            pivots = r.pivots;
            ctx.reset(mark);
            for t in &factors {
                ctx.charge(nat_words(t))?;
                ctx.tick(1)?;
            }
            mark = ctx.used;
            torsion[i + 2] = factors;
            ctx.charge(crate::words_of::<u32>(pivots.capacity()))?;
        }
        // C_(i-1) has dims[i], leaves by ranks[i] and is reached by ranks[i + 1]
        let mut groups: Vec<Group> = vec![];
        for (i, &n) in dims.iter().enumerate() {
            groups.push(Group { rank: n - ranks[i] - ranks[i + 1], torsion: std::mem::take(&mut torsion[i + 1]) });
        }
        if !reduced && !groups.is_empty() {
            groups.remove(0);
            if let Some(g) = groups.first_mut() {
                g.rank += 1;
            }
        }
        Ok(Homology { lowest, groups })
    }
}
