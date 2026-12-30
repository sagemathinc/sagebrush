//! Relation building and naive relation collection.
//!
//! Each relation is a sparse homogeneous equation `sum(coeff * log) ≡ 0`,
//! stored as `(column, coeff)` pairs. Coefficients follow the identity
//!
//! ```text
//! sum e_q log q + [M<0] log(-1) - log V - sum f_q vlog(q) ≡ 0  (mod p-1)
//! ```
//!
//! with `M = c1*V - c2*T` and `N(c1 + c2*omega)` giving the ideal part.

use super::factorbase::{DivMagic, FactorBase};
use super::held::{bytes, Held};
use super::modarith::mulmod_u64;
use super::setup::Setup;
use sagebrush_ledger::EngineError;

/// A sparse homogeneous relation.
pub type Relation = Vec<(usize, i64)>;

/// Trial-factor `x > 0` over `magics` using Granlund–Montgomery exact
/// divisibility (zero divisions). Appends `(col, exp)` pairs to `out` and
/// returns the leftover cofactor (1 iff completely smooth).
#[inline]
pub(crate) fn trial_factor_rat(
    mut x: u128,
    magics: &[DivMagic],
    out: &mut Vec<(usize, i64)>,
) -> u128 {
    let mut start = 0usize;
    if let Some(first) = magics.first() {
        if first.q == 2 {
            let tz = x.trailing_zeros();
            if tz > 0 {
                x >>= tz;
                out.push((0, tz as i64));
            }
            start = 1;
        }
    }
    if x > u64::MAX as u128 {
        for (idx, m) in magics.iter().enumerate().skip(start) {
            let prod = x.wrapping_mul(m.inv128);
            if prod <= m.max_quot128 {
                x = prod;
                let mut e = 1i64;
                loop {
                    let p2 = x.wrapping_mul(m.inv128);
                    if p2 <= m.max_quot128 {
                        x = p2;
                        e += 1;
                    } else {
                        break;
                    }
                }
                out.push((idx, e));
                if x <= u64::MAX as u128 {
                    start = idx + 1;
                    break;
                }
            }
        }
        if x > u64::MAX as u128 {
            return x;
        }
    }
    let mut x64 = x as u64;
    if x64 == 1 {
        return 1;
    }
    let b_max = magics.last().map(|m| m.q).unwrap_or(0);
    for (idx, m) in magics.iter().enumerate().skip(start) {
        if m.q.saturating_mul(m.q) > x64 {
            // No prime < m.q divides x64, so x64 is prime.
            if x64 <= b_max {
                if let Ok(pos) = magics[idx..].binary_search_by_key(&x64, |dm| dm.q) {
                    out.push((idx + pos, 1));
                    return 1;
                }
            }
            return x64 as u128;
        }
        let prod = x64.wrapping_mul(m.inv64);
        if prod <= m.max_quot64 {
            x64 = prod;
            let mut e = 1i64;
            loop {
                let p2 = x64.wrapping_mul(m.inv64);
                if p2 <= m.max_quot64 {
                    x64 = p2;
                    e += 1;
                } else {
                    break;
                }
            }
            out.push((idx, e));
            if x64 == 1 {
                return 1;
            }
        }
    }
    x64 as u128
}

/// Build a full or 1-large-prime partial relation for `(c1, c2)` (`c1 >= 1`, `c2 != 0`),
/// writing entries into `row`. Returns `None` on reject, `Some(None)` on a full
/// relation, or `Some(Some(lp))` on a partial relation with prime cofactor `lp`
/// in `(fb.b_rat, lp_bound]`.
pub(crate) fn build_relation_lp_into(
    setup: &Setup,
    fb: &FactorBase,
    c1: u64,
    c2: i64,
    lp_bound: u64,
    row: &mut Relation,
) -> Option<Option<u64>> {
    if c1 == 0 || c2 == 0 {
        return None;
    }
    if num_integer::gcd(c1, c2.unsigned_abs()) != 1 {
        return None;
    }
    let c1i = c1 as i128;
    let c2i = c2 as i128;
    let m_val = c1i * setup.v_coef - c2i * setup.t_coef;
    if m_val == 0 {
        return None;
    }

    row.clear();

    // Algebraic side first when 1-LP is active: N fits in u64 and only scans split/ramified primes.
    if lp_bound > fb.b_rat {
        let nalg = setup.field.norm(c1i, c2i) as u128;
        if !factor_alg_into(nalg, c1, c2, fb, row) {
            return None;
        }
        let lo = trial_factor_rat(m_val.unsigned_abs(), &fb.rat_magic, row);
        if lo == 1 {
            row.push((fb.col_v, -1));
            return Some(None);
        }
        if lo <= lp_bound as u128 {
            let lp = lo as u64;
            // Guaranteed prime if lp < b_rat^2; check primality otherwise.
            let b_sq = (fb.b_rat as u128).saturating_mul(fb.b_rat as u128);
            if lo < b_sq || super::factorization::is_prime_u64(lp) {
                row.push((fb.col_v, -1));
                return Some(Some(lp));
            }
        }
        return None;
    }

    // Exact-smooth path (lp_bound <= fb.b_rat): rational side first.
    let lo = trial_factor_rat(m_val.unsigned_abs(), &fb.rat_magic, row);
    if lo != 1 {
        return None;
    }
    let nalg = setup.field.norm(c1i, c2i) as u128;
    if !factor_alg_into(nalg, c1, c2, fb, row) {
        return None;
    }
    row.push((fb.col_v, -1));
    Some(None)
}

#[inline]
fn factor_alg_into(
    nalg: u128,
    c1: u64,
    c2: i64,
    fb: &FactorBase,
    row: &mut Relation,
) -> bool {
    if nalg == 0 {
        return false;
    }
    if nalg <= u64::MAX as u128 {
        let mut x64 = nalg as u64;
        for (idx, ap) in fb.alg_primes.iter().enumerate() {
            if x64 == 1 {
                break;
            }
            let q = ap.magic.q;
            if q.saturating_mul(q) > x64 {
                // For coprime (c1, c2), every prime dividing N is split or ramified,
                // so x64 is prime.
                if x64 <= fb.b_alg {
                    if let Ok(pos) = fb.alg_primes[idx..].binary_search_by_key(&x64, |p| p.magic.q)
                    {
                        let ap2 = &fb.alg_primes[idx + pos];
                        let col = if ap2.n_roots == 1 {
                            ap2.col0
                        } else {
                            let q2 = ap2.magic.q;
                            let c1m = c1 % q2;
                            let c2m = c2.rem_euclid(q2 as i64) as u64;
                            if (c1m + mulmod_u64(c2m, ap2.rho0, q2)).is_multiple_of(q2) {
                                ap2.col0
                            } else {
                                ap2.col1
                            }
                        };
                        row.push((col, -1));
                        return true;
                    }
                }
                return false;
            }
            let e: i64 = if q == 2 {
                let tz = x64.trailing_zeros();
                if tz == 0 {
                    continue;
                }
                x64 >>= tz;
                tz as i64
            } else {
                let prod = x64.wrapping_mul(ap.magic.inv64);
                if prod > ap.magic.max_quot64 {
                    continue;
                }
                x64 = prod;
                let mut cnt = 1i64;
                loop {
                    let p2 = x64.wrapping_mul(ap.magic.inv64);
                    if p2 <= ap.magic.max_quot64 {
                        x64 = p2;
                        cnt += 1;
                    } else {
                        break;
                    }
                }
                cnt
            };
            let col = if ap.n_roots == 1 {
                ap.col0
            } else {
                let c1m = c1 % q;
                let c2m = c2.rem_euclid(q as i64) as u64;
                if (c1m + mulmod_u64(c2m, ap.rho0, q)).is_multiple_of(q) {
                    ap.col0
                } else {
                    ap.col1
                }
            };
            row.push((col, -e));
        }
        x64 == 1
    } else {
        let mut x = nalg;
        for ap in &fb.alg_primes {
            if x == 1 {
                break;
            }
            let q = ap.magic.q;
            let e: i64 = if q == 2 {
                let tz = x.trailing_zeros();
                if tz == 0 {
                    continue;
                }
                x >>= tz;
                tz as i64
            } else {
                let prod = x.wrapping_mul(ap.magic.inv128);
                if prod > ap.magic.max_quot128 {
                    continue;
                }
                x = prod;
                let mut cnt = 1i64;
                loop {
                    let p2 = x.wrapping_mul(ap.magic.inv128);
                    if p2 <= ap.magic.max_quot128 {
                        x = p2;
                        cnt += 1;
                    } else {
                        break;
                    }
                }
                cnt
            };
            let col = if ap.n_roots == 1 {
                ap.col0
            } else {
                let c1m = c1 % q;
                let c2m = c2.rem_euclid(q as i64) as u64;
                if (c1m + mulmod_u64(c2m, ap.rho0, q)).is_multiple_of(q) {
                    ap.col0
                } else {
                    ap.col1
                }
            };
            row.push((col, -e));
        }
        x == 1
    }
}

/// The most entries a relation has before two are combined: the distinct
/// primes of the rational side (below 2^128: at most 26), those of the norm
/// (26) and V.  A scratch row of this capacity never grows.
pub(crate) const ROW_MAX: usize = 64;

/// Sort `buf` by column, add the entries of one column and drop those that
/// are 0.
fn collect_columns(buf: &mut Vec<(usize, i64)>) {
    buf.sort_unstable_by_key(|&(c, _)| c);
    let mut n = 0usize;
    for i in 0..buf.len() {
        let (c, e) = buf[i];
        if n > 0 && buf[n - 1].0 == c {
            buf[n - 1].1 += e;
        } else {
            buf[n] = (c, e);
            n += 1;
        }
    }
    buf.truncate(n);
    buf.retain(|&(_, e)| e != 0);
}

/// Combine two partial relations sharing the same large prime `P`: `r1 - r2`
/// into `buf`, which is left empty if the difference cancels identically.
pub(crate) fn combine_partials(r1: &[(usize, i64)], r2: &[(usize, i64)], buf: &mut Vec<(usize, i64)>) {
    buf.clear();
    buf.extend_from_slice(r1);
    buf.extend(r2.iter().map(|&(c, e)| (c, -e)));
    collect_columns(buf);
}

/// Build the relation for a single `(c1, c2)` pair (`c1 >= 1`, `c2 != 0`), or
/// `None` if the pair does not yield a valid relation (non-coprime, `M = 0`,
/// or either side not smooth over the factor base).
///
/// `M = c1*V - c2*T` is the rational side; `N(c1 + c2*omega)` the algebraic
/// side. Both must factor completely over the factor base.
#[cfg(test)]
pub(crate) fn build_relation(setup: &Setup, fb: &FactorBase, c1: u64, c2: i64) -> Option<Relation> {
    let mut row = Vec::with_capacity(ROW_MAX);
    match build_relation_lp_into(setup, fb, c1, c2, 0, &mut row)? {
        None => Some(row),
        Some(_) => None,
    }
}

/// Collect up to `target` main relations by scanning `c1 in 1..=c1max` and
/// `c2 in -c2max..=c2max` (skipping `c2 = 0`): what the sieve finds, pair by
/// pair.
#[cfg(test)]
pub(crate) fn collect_relations(
    setup: &Setup,
    fb: &FactorBase,
    c1max: u64,
    c2max: u64,
    target: usize,
) -> Vec<Relation> {
    let mut rows: Vec<Relation> = Vec::new();
    let c2m = c2max as i64;

    'outer: for c1 in 1..=c1max {
        for c2 in -c2m..=c2m {
            if c2 == 0 {
                continue;
            }
            if let Some(row) = build_relation(setup, fb, c1, c2) {
                rows.push(row);
                if rows.len() >= target {
                    break 'outer;
                }
            }
        }
    }
    rows
}

/// Substitute `log(q, rho1) = log(q) - log(q, rho0)` for every split prime `q`
/// present in both the rational and algebraic bases, removing `col1` from every
/// relation in place.
pub fn eliminate_split_ideals(fb: &FactorBase, rels: &mut [Relation], held: &mut Held) -> Result<(), EngineError> {
    let mut sub_map: Vec<Option<(usize, usize)>> = held.filled(None, fb.ncol)?;
    for ap in &fb.alg_primes {
        if ap.n_roots == 2 {
            if let Some(rc) = ap.rat_col {
                sub_map[ap.col1] = Some((rc, ap.col0));
            }
        }
    }
    // (an entry becomes two at most)
    let mut buf: Relation = Vec::with_capacity(4 * ROW_MAX);
    for row in rels.iter_mut() {
        buf.clear();
        for &(col, coeff) in row.iter() {
            if col < sub_map.len() {
                if let Some((rc, c0)) = sub_map[col] {
                    buf.push((rc, coeff));
                    buf.push((c0, -coeff));
                    continue;
                }
            }
            buf.push((col, coeff));
        }
        collect_columns(&mut buf);
        if buf.len() > row.capacity() {
            let longer = held.copy(&buf)?;
            held.give(bytes::<(usize, i64)>(row.capacity()));
            *row = longer;
        } else {
            row.clear();
            row.extend_from_slice(&buf);
        }
    }
    held.drop_vec(sub_map);
    Ok(())
}

/// Appends the relations of the ramified primes (`log(q) - 2*log(q, rho) = 0`)
/// to `rels`; paired with [`eliminate_split_ideals`].
pub fn ramified_triple_relations(fb: &FactorBase, rels: &mut Vec<Relation>, held: &mut Held) -> Result<(), EngineError> {
    for ap in &fb.alg_primes {
        if ap.n_roots == 1 {
            if let Some(rc) = ap.rat_col {
                let row = held.copy(&[(rc, 1), (ap.col0, -2)])?;
                held.push(rels, row)?;
            }
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use super::super::setup::build_setup;

    #[test]
    fn collects_some() {
        let mut held = super::super::tests::held();
        let setup = build_setup(4294967387u64).unwrap();
        let fb = FactorBase::build(&setup.field, 400, 400, &mut held).unwrap();
        let rels = collect_relations(&setup, &fb, 250, 250, fb.ncol + 80);
        assert!(rels.len() > fb.ncol);
        // every entry is a valid column
        for r in &rels {
            for &(c, _) in r {
                assert!(c < fb.ncol);
            }
        }
    }

    // r1 - r2 by column, entries that cancel dropped; and the substitution
    // of a split prime's second ideal, which leaves no entry in its column.
    #[test]
    fn combines_and_substitutes() {
        let mut buf = Vec::new();
        combine_partials(&[(3, 1), (0, 2), (7, -1)], &[(7, -1), (5, 4), (0, 1)], &mut buf);
        assert_eq!(buf, vec![(0, 1), (3, 1), (5, -4)]);
        combine_partials(&[(1, 1), (2, -3)], &[(2, -3), (1, 1)], &mut buf);
        assert!(buf.is_empty());

        let mut held = super::super::tests::held();
        let before = held.used();
        let setup = build_setup(4294967387u64).unwrap();
        let fb = FactorBase::build(&setup.field, 400, 400, &mut held).unwrap();
        let split: Vec<_> = fb.alg_primes.iter().filter(|ap| ap.n_roots == 2 && ap.rat_col.is_some()).collect();
        let (a, b) = (split[0], split[1]);
        // log(a, rho1) + 2 log(b, rho1) - log(a, rho0) - 3 log(b): four entries become
        // log(a) - 2 log(a, rho0) - log(b) - 2 log(b, rho0)
        let mut rels = vec![held.copy(&[(a.col1, 1), (b.col1, 2), (a.col0, -1), (b.rat_col.unwrap(), -3)]).unwrap()];
        eliminate_split_ideals(&fb, &mut rels, &mut held).unwrap();
        let mut want = vec![(a.rat_col.unwrap(), 1), (a.col0, -2), (b.rat_col.unwrap(), -1), (b.col0, -2)];
        want.sort_unstable();
        assert_eq!(rels[0], want);
        let n = rels.len();
        ramified_triple_relations(&fb, &mut rels, &mut held).unwrap();
        assert_eq!(rels.len() - n, fb.alg_primes.iter().filter(|ap| ap.n_roots == 1 && ap.rat_col.is_some()).count());
        assert!(rels[n..].iter().all(|r| r.len() == 2 && r[0].1 == 1 && r[1].1 == -2));
        assert!(held.used() > before);
    }
}
