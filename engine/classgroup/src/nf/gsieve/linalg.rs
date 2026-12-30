//! Sparse linear algebra over `Z/ellZ` for a prime `ell`:
//! structured Gaussian elimination (SGE) followed by Conjugate Gradient
//! (Lanczos) on `B = A^T D A`, with a dense forward-elimination path for tiny
//! cores.
//!
//! Generic over [`ModRing`], dispatching to [`Mont64`] for `ell < 2^64`,
//! [`Mont128`] for `2^64 <= ell < 2^128`, and wider fixed-width rings beyond.

use super::descent::SplitMix64;
use super::held::{bytes, Held};
use super::modarith::{ModRing, Mont128, Mont64};
use super::relations::{Relation, ROW_MAX};
use super::u256::{Mont192, Mont256, U256};
use super::GsieveError;
use sagebrush_ledger::EngineError;
use std::collections::VecDeque;

/// Core dimension threshold at or below which dense forward elimination is used.
const DENSE_THRESHOLD: usize = 140;
/// Maximum row weight allowed when merging rows in SGE.
const SGE_MAX_WEIGHT: usize = 80;
/// Maximum absolute coefficient kept in SGE merged rows (fits comfortably in `i32`).
const SGE_MAX_COEFF: i64 = 8192;

/// Canonicalize a sparse relation into `buf`: sort by column, sum duplicates, drop zeros.
fn canonicalize_into(r: &[(usize, i64)], buf: &mut Vec<(usize, i64)>) {
    buf.clear();
    buf.extend(r.iter().copied().filter(|&(_, c)| c != 0));
    buf.sort_unstable_by_key(|&(col, _)| col);
    let mut n = 0usize;
    for i in 0..buf.len() {
        let (col, coeff) = buf[i];
        if n > 0 && buf[n - 1].0 == col {
            buf[n - 1].1 += coeff;
        } else {
            buf[n] = (col, coeff);
            n += 1;
        }
    }
    buf.truncate(n);
    buf.retain(|&(_, c)| c != 0);
}

/// Compute `r1 + scale * r2` on sorted canonical rows, returning `None` if any
/// resulting coefficient exceeds `SGE_MAX_COEFF` or weight exceeds `max_weight`.
fn merge_rows(
    r1: &[(usize, i64)],
    r2: &[(usize, i64)],
    scale: i64,
    max_weight: usize,
) -> Option<Vec<(usize, i64)>> {
    let mut out = Vec::with_capacity((r1.len() + r2.len()).min(max_weight + 1));
    let (mut i, mut j) = (0usize, 0usize);
    while i < r1.len() && j < r2.len() {
        let (c1, v1) = r1[i];
        let (c2, v2) = r2[j];
        let (col, val) = if c1 < c2 {
            i += 1;
            (c1, v1)
        } else if c2 < c1 {
            j += 1;
            (c2, v2.checked_mul(scale)?)
        } else {
            i += 1;
            j += 1;
            (c1, v1.checked_add(v2.checked_mul(scale)?)?)
        };
        if val != 0 {
            if val.abs() > SGE_MAX_COEFF || out.len() >= max_weight {
                return None;
            }
            out.push((col, val));
        }
    }
    while i < r1.len() {
        let (col, val) = r1[i];
        i += 1;
        if val.abs() > SGE_MAX_COEFF || out.len() >= max_weight {
            return None;
        }
        out.push((col, val));
    }
    while j < r2.len() {
        let (col, v2) = r2[j];
        j += 1;
        let val = v2.checked_mul(scale)?;
        if val.abs() > SGE_MAX_COEFF || out.len() >= max_weight {
            return None;
        }
        out.push((col, val));
    }
    Some(out)
}

struct SgeResult {
    /// Remapped core rows (columns in `0..core_cols.len()`).
    core_rows: Vec<Vec<(usize, i32)>>,
    /// Mapping from core column `0..kcols` back to original column index.
    core_cols: Vec<usize>,
    /// Reconstruction steps in elimination order: `(eliminated_orig_col, orig_row)`.
    backsub: Vec<(usize, Vec<(usize, i64)>)>,
    /// Largest original column index seen plus one.
    n_orig_cols: usize,
}

/// Drain singleton columns (degree 1).
#[allow(clippy::too_many_arguments)]
fn drain_singletons(
    single_q: &mut VecDeque<usize>,
    rows: &[Vec<(usize, i64)>],
    row_alive: &mut [bool],
    col_deg: &mut [u32],
    col_rows: &[Vec<usize>],
    active_cols: &mut usize,
    total_nnz: &mut usize,
    backsub: &mut Vec<(usize, Vec<(usize, i64)>)>,
    held: &mut Held,
) -> Result<(), EngineError> {
    while let Some(c) = single_q.pop_front() {
        if col_deg[c] != 1 {
            continue;
        }
        // Locate the unique alive row containing c.
        let mut found_r = None;
        for &ri in &col_rows[c] {
            if row_alive[ri] && rows[ri].binary_search_by_key(&c, |&(col, _)| col).is_ok() {
                found_r = Some(ri);
                break;
            }
        }
        let ri = match found_r {
            Some(r) => r,
            None => continue,
        };
        // Check if c is the sole degree-1 column in row ri (safe to back-substitute).
        let sole_single = rows[ri]
            .iter()
            .all(|&(col, _)| col == c || col_deg[col] >= 2);
        if sole_single {
            let saved = held.copy(&rows[ri])?;
            held.push(backsub, (c, saved))?;
        }
        row_alive[ri] = false;
        *total_nnz -= rows[ri].len();
        for &(col, _) in &rows[ri] {
            col_deg[col] -= 1;
            if col_deg[col] == 0 {
                *active_cols -= 1;
            } else if col_deg[col] == 1 {
                held.queue_room(single_q)?;
                single_q.push_back(col);
            }
        }
    }
    Ok(())
}

/// Structured Gaussian elimination: singleton pruning + bounded-fill weight-2
/// and weight-3 `±1`-pivot merging in exact integer arithmetic.
fn sge_reduce(relations: &[Relation], held: &mut Held) -> Result<SgeResult, GsieveError> {
    let mark = held.used();
    let mut rows: Vec<Vec<(usize, i64)>> = held.vec(relations.len())?;
    let mut canon_buf: Vec<(usize, i64)> = Vec::with_capacity(2 * ROW_MAX);
    let mut max_col = 0usize;
    let mut any_col = false;
    for r in relations {
        canonicalize_into(r, &mut canon_buf);
        if !canon_buf.is_empty() {
            for &(c, _) in &canon_buf {
                max_col = max_col.max(c);
                any_col = true;
            }
            let row = held.copy(&canon_buf)?;
            rows.push(row);
        }
    }
    drop(canon_buf);
    if rows.is_empty() || !any_col {
        drop(rows);
        held.settle(mark);
        return Err(GsieveError::InsufficientRelations);
    }

    let n_orig_cols = max_col + 1;
    let mut row_alive = held.filled(true, rows.len())?;
    let mut col_deg = held.filled(0u32, n_orig_cols)?;
    for r in &rows {
        for &(c, _) in r {
            col_deg[c] += 1;
        }
    }
    let mut col_rows: Vec<Vec<usize>> = held.vec(n_orig_cols)?;
    for &deg in &col_deg {
        col_rows.push(held.vec(deg as usize)?);
    }
    for (ri, r) in rows.iter().enumerate() {
        for &(c, _) in r {
            col_rows[c].push(ri);
        }
    }

    let mut active_cols = col_deg.iter().filter(|&&d| d > 0).count();
    let mut total_nnz: usize = rows.iter().map(|r| r.len()).sum();
    let mut backsub: Vec<(usize, Vec<(usize, i64)>)> = Vec::new();
    let mut single_q: VecDeque<usize> = VecDeque::new();
    for (c, &deg) in col_deg.iter().enumerate() {
        if deg == 1 {
            held.queue_room(&mut single_q)?;
            single_q.push_back(c);
        }
    }

    drain_singletons(
        &mut single_q,
        &rows,
        &mut row_alive,
        &mut col_deg,
        &col_rows,
        &mut active_cols,
        &mut total_nnz,
        &mut backsub,
        held,
    )?;

    // Cost-adaptive SGE merging (deg 2..=5) while active_cols > 80:
    // accept merges that strictly lower the CG work metric `total_nnz * active_cols`.
    if active_cols > 80 {
        for pass in 0..10 {
            sagebrush_interrupt::check();
            let mut merged_any = false;
            let max_deg: u32 = match pass {
                0..=2 => 2,
                3..=5 => 3,
                6..=7 => 4,
                _ => 5,
            };

            for c in 0..n_orig_cols {
                if c & 63 == 0 {
                    sagebrush_interrupt::check();
                }
                if active_cols <= 80 {
                    break;
                }
                let deg = col_deg[c];
                if deg < 2 || deg > max_deg {
                    continue;
                }
                let mut inc = [(0usize, 0i64); 5];
                let mut inc_len = 0usize;
                for &ri in &col_rows[c] {
                    if row_alive[ri] {
                        if let Ok(pos) = rows[ri].binary_search_by_key(&c, |&(col, _)| col) {
                            let coeff = rows[ri][pos].1;
                            if !inc[..inc_len].iter().any(|&(r0, _)| r0 == ri) {
                                if inc_len < 5 {
                                    inc[inc_len] = (ri, coeff);
                                }
                                inc_len += 1;
                            }
                        }
                    }
                }
                if inc_len as u32 != deg {
                    continue;
                }
                let inc = &inc[..inc_len];

                // Pick lightest row with ±1 coefficient in column c as pivot.
                let piv_idx = inc
                    .iter()
                    .enumerate()
                    .filter(|&(_, &(_, coeff))| coeff == 1 || coeff == -1)
                    .min_by_key(|&(_, &(ri, _))| rows[ri].len())
                    .map(|(idx, _)| idx);
                let piv_idx = match piv_idx {
                    Some(idx) => idx,
                    None => continue,
                };
                let (r_piv, piv_coeff) = inc[piv_idx];

                // Quick upper-bound fill filter before constructing merged rows.
                let piv_w = rows[r_piv].len();
                if deg >= 3 && (deg as usize - 2) * piv_w > SGE_MAX_WEIGHT {
                    continue;
                }

                // Preview all merged rows before committing.
                let mut new_rows: Vec<(usize, Vec<(usize, i64)>)> =
                    Vec::with_capacity(inc.len() - 1);
                let mut old_nnz_sum = piv_w;
                let mut new_nnz_sum = 0usize;
                let mut ok = true;
                for (idx, &(ri, coeff)) in inc.iter().enumerate() {
                    if idx == piv_idx {
                        continue;
                    }
                    old_nnz_sum += rows[ri].len();
                    let scale = -coeff * piv_coeff;
                    match merge_rows(&rows[ri], &rows[r_piv], scale, SGE_MAX_WEIGHT) {
                        Some(nr) => {
                            new_nnz_sum += nr.len();
                            new_rows.push((ri, nr));
                        }
                        None => {
                            ok = false;
                            break;
                        }
                    }
                }
                if !ok {
                    continue;
                }

                // Accept iff `new_total_nnz * (active_cols - 1) <= old_total_nnz * active_cols`.
                if deg >= 3 {
                    let new_total = total_nnz + new_nnz_sum - old_nnz_sum;
                    if (new_total as u128) * ((active_cols - 1) as u128)
                        > (total_nnz as u128) * (active_cols as u128)
                    {
                        continue;
                    }
                }

                // Commit merge.
                let saved = held.copy(&rows[r_piv])?;
                held.push(&mut backsub, (c, saved))?;
                row_alive[r_piv] = false;
                total_nnz -= rows[r_piv].len();
                for &(col, _) in &rows[r_piv] {
                    col_deg[col] -= 1;
                    if col_deg[col] == 0 {
                        active_cols -= 1;
                    } else if col_deg[col] == 1 {
                        held.queue_room(&mut single_q)?;
                        single_q.push_back(col);
                    }
                }

                for (ri, nr) in new_rows {
                    total_nnz -= rows[ri].len();
                    for &(col, _) in &rows[ri] {
                        col_deg[col] -= 1;
                        if col_deg[col] == 0 {
                            active_cols -= 1;
                        } else if col_deg[col] == 1 {
                            held.queue_room(&mut single_q)?;
                            single_q.push_back(col);
                        }
                    }
                    if nr.is_empty() {
                        row_alive[ri] = false;
                        held.drop_vec(std::mem::take(&mut rows[ri]));
                    } else {
                        total_nnz += nr.len();
                        for &(col, _) in &nr {
                            if col_deg[col] == 0 {
                                active_cols += 1;
                            }
                            col_deg[col] += 1;
                            held.push(&mut col_rows[col], ri)?;
                        }
                        let charged_nr = held.copy(&nr)?;
                        drop(nr);
                        held.drop_vec(std::mem::replace(&mut rows[ri], charged_nr));
                    }
                }

                merged_any = true;
                if !single_q.is_empty() {
                    drain_singletons(
                        &mut single_q,
                        &rows,
                        &mut row_alive,
                        &mut col_deg,
                        &col_rows,
                        &mut active_cols,
                        &mut total_nnz,
                        &mut backsub,
                        held,
                    )?;
                }
            }

            if !merged_any {
                break;
            }
        }
    }

    // Collect surviving core columns and rows.
    let kcols = col_deg.iter().filter(|&&d| d > 0).count();
    if kcols == 0 {
        drop((rows, row_alive, col_deg, col_rows, single_q, backsub));
        held.settle(mark);
        return Err(GsieveError::InsufficientRelations);
    }
    let mut core_cols: Vec<usize> = held.vec(kcols)?;
    core_cols.extend((0..n_orig_cols).filter(|&c| col_deg[c] > 0));
    let mut remap = held.filled(usize::MAX, n_orig_cols)?;
    for (new_c, &orig_c) in core_cols.iter().enumerate() {
        remap[orig_c] = new_c;
    }

    let n_surviving = rows
        .iter()
        .enumerate()
        .filter(|&(ri, r)| row_alive[ri] && !r.is_empty())
        .count();
    if n_surviving + 1 < kcols {
        drop((rows, row_alive, col_deg, col_rows, single_q, backsub, core_cols, remap));
        held.settle(mark);
        return Err(GsieveError::InsufficientRelations);
    }

    let mut core_rows: Vec<Vec<(usize, i32)>> = held.vec(n_surviving)?;
    for (ri, r) in rows.iter().enumerate() {
        if !row_alive[ri] || r.is_empty() {
            continue;
        }
        let mut mapped = held.vec(r.len())?;
        for &(orig_c, coeff) in r {
            let nc = remap[orig_c];
            debug_assert!(nc < kcols);
            mapped.push((nc, coeff as i32));
        }
        core_rows.push(mapped);
    }

    drop((rows, row_alive, col_deg, col_rows, single_q, remap));
    let kept = bytes::<usize>(core_cols.capacity())
        + bytes::<Vec<(usize, i32)>>(core_rows.capacity())
        + core_rows
            .iter()
            .map(|r| bytes::<(usize, i32)>(r.capacity()))
            .sum::<u64>()
        + bytes::<(usize, Vec<(usize, i64)>)>(backsub.capacity())
        + backsub
            .iter()
            .map(|(_, r)| bytes::<(usize, i64)>(r.capacity()))
            .sum::<u64>();
    held.settle(mark + kept);

    Ok(SgeResult {
        core_rows,
        core_cols,
        backsub,
        n_orig_cols,
    })
}

/// Select a compact subset of core rows (at most `kcols + slack`, lightest
/// rows first) while ensuring every column stays covered at least twice.
fn trim_excess_rows<'a>(
    rows: &'a [Vec<(usize, i32)>],
    kcols: usize,
    slack: usize,
    held: &mut Held,
) -> Result<Vec<&'a Vec<(usize, i32)>>, EngineError> {
    let cap = kcols + slack;
    if rows.len() <= cap {
        let mut out = held.vec(rows.len())?;
        out.extend(rows.iter());
        return Ok(out);
    }
    let mark = held.used();
    let mut order: Vec<usize> = held.vec(rows.len())?;
    order.extend(0..rows.len());
    order.sort_unstable_by_key(|&i| rows[i].len());

    let mut cov = held.filled(0u32, kcols)?;
    let mut used = held.filled(false, rows.len())?;
    let mut out: Vec<&'a Vec<(usize, i32)>> = held.vec(rows.len())?;

    // First pass: ensure every column has coverage >= 2.
    for &ri in &order {
        if rows[ri].iter().any(|&(c, _)| cov[c] < 2) {
            used[ri] = true;
            for &(c, _) in &rows[ri] {
                cov[c] += 1;
            }
            out.push(&rows[ri]);
        }
    }
    // Second pass: fill up to cap with the lightest remaining rows.
    for &ri in &order {
        if out.len() >= cap {
            break;
        }
        if !used[ri] {
            used[ri] = true;
            out.push(&rows[ri]);
        }
    }
    drop((order, cov, used));
    held.settle(mark + bytes::<&Vec<(usize, i32)>>(out.capacity()));
    Ok(out)
}

/// Split CSR matrix storing `+1`, `-1`, and general small-integer entries
/// separately for both `A` and `A^T` so matvecs are gather-only and mostly
/// pure modular add/sub.
struct SplitCsr {
    nrows: usize,
    ncols: usize,
    pos_off: Vec<usize>,
    pos_idx: Vec<u32>,
    neg_off: Vec<usize>,
    neg_idx: Vec<u32>,
    gen_off: Vec<usize>,
    gen_idx: Vec<(u32, i32)>,
    t_pos_off: Vec<usize>,
    t_pos_idx: Vec<u32>,
    t_neg_off: Vec<usize>,
    t_neg_idx: Vec<u32>,
    t_gen_off: Vec<usize>,
    t_gen_idx: Vec<(u32, i32)>,
}

impl SplitCsr {
    fn build(rows: &[&Vec<(usize, i32)>], ncols: usize, held: &mut Held) -> Result<Self, EngineError> {
        let nrows = rows.len();
        let (mut pos_tot, mut neg_tot, mut gen_tot) = (0usize, 0usize, 0usize);
        let mut t_pos_cnt = held.filled(0usize, ncols)?;
        let mut t_neg_cnt = held.filled(0usize, ncols)?;
        let mut t_gen_cnt = held.filled(0usize, ncols)?;
        for r in rows {
            for &(c, coeff) in r.iter() {
                if coeff == 1 {
                    pos_tot += 1;
                    t_pos_cnt[c] += 1;
                } else if coeff == -1 {
                    neg_tot += 1;
                    t_neg_cnt[c] += 1;
                } else if coeff != 0 {
                    gen_tot += 1;
                    t_gen_cnt[c] += 1;
                }
            }
        }

        let mut pos_off = held.vec(nrows + 1)?;
        let mut neg_off = held.vec(nrows + 1)?;
        let mut gen_off = held.vec(nrows + 1)?;
        let mut pos_idx = held.vec(pos_tot)?;
        let mut neg_idx = held.vec(neg_tot)?;
        let mut gen_idx = held.vec(gen_tot)?;

        pos_off.push(0);
        neg_off.push(0);
        gen_off.push(0);
        for r in rows {
            for &(c, coeff) in r.iter() {
                if coeff == 1 {
                    pos_idx.push(c as u32);
                } else if coeff == -1 {
                    neg_idx.push(c as u32);
                } else if coeff != 0 {
                    gen_idx.push((c as u32, coeff));
                }
            }
            pos_off.push(pos_idx.len());
            neg_off.push(neg_idx.len());
            gen_off.push(gen_idx.len());
        }

        let mut build_offsets = |cnts: &[usize]| -> Result<(Vec<usize>, usize), EngineError> {
            let mut off = held.vec(cnts.len() + 1)?;
            let mut cur = 0usize;
            off.push(0);
            for &c in cnts {
                cur += c;
                off.push(cur);
            }
            Ok((off, cur))
        };
        let (t_pos_off, t_pos_tot) = build_offsets(&t_pos_cnt)?;
        let (t_neg_off, t_neg_tot) = build_offsets(&t_neg_cnt)?;
        let (t_gen_off, t_gen_tot) = build_offsets(&t_gen_cnt)?;
        held.drop_vec(t_pos_cnt);
        held.drop_vec(t_neg_cnt);
        held.drop_vec(t_gen_cnt);

        let mut t_pos_idx = held.filled(0u32, t_pos_tot)?;
        let mut t_neg_idx = held.filled(0u32, t_neg_tot)?;
        let mut t_gen_idx = held.filled((0u32, 0i32), t_gen_tot)?;

        let mut p_cur = held.copy(&t_pos_off[..ncols])?;
        let mut n_cur = held.copy(&t_neg_off[..ncols])?;
        let mut g_cur = held.copy(&t_gen_off[..ncols])?;

        for (ri, r) in rows.iter().enumerate() {
            let ru = ri as u32;
            for &(c, coeff) in r.iter() {
                if coeff == 1 {
                    t_pos_idx[p_cur[c]] = ru;
                    p_cur[c] += 1;
                } else if coeff == -1 {
                    t_neg_idx[n_cur[c]] = ru;
                    n_cur[c] += 1;
                } else if coeff != 0 {
                    t_gen_idx[g_cur[c]] = (ru, coeff);
                    g_cur[c] += 1;
                }
            }
        }
        held.drop_vec(p_cur);
        held.drop_vec(n_cur);
        held.drop_vec(g_cur);

        Ok(SplitCsr {
            nrows,
            ncols,
            pos_off,
            pos_idx,
            neg_off,
            neg_idx,
            gen_off,
            gen_idx,
            t_pos_off,
            t_pos_idx,
            t_neg_off,
            t_neg_idx,
            t_gen_off,
            t_gen_idx,
        })
    }

    /// Never inlined: WebAssembly hosts optimize functions across call boundaries,
    /// so keeping the matvec as its own function lets the first call tier up.
    #[inline(never)]
    fn matvec_a<R: ModRing>(&self, ring: R, x: &[R::Elem], out: &mut [R::Elem]) {
        for (i, slot) in out.iter_mut().enumerate().take(self.nrows) {
            let mut pos = ring.acc_zero();
            let mut neg = ring.acc_zero();
            for &c in &self.pos_idx[self.pos_off[i]..self.pos_off[i + 1]] {
                ring.acc_add(&mut pos, x[c as usize]);
            }
            for &c in &self.neg_idx[self.neg_off[i]..self.neg_off[i + 1]] {
                ring.acc_add(&mut neg, x[c as usize]);
            }
            for &(c, coeff) in &self.gen_idx[self.gen_off[i]..self.gen_off[i + 1]] {
                if coeff > 0 {
                    ring.acc_add_scaled(&mut pos, x[c as usize], coeff as u32);
                } else {
                    ring.acc_add_scaled(&mut neg, x[c as usize], coeff.unsigned_abs());
                }
            }
            *slot = ring.acc_finish(pos, neg);
        }
    }

    #[inline(never)]
    fn matvec_at<R: ModRing>(&self, ring: R, y: &[R::Elem], out: &mut [R::Elem]) {
        for (j, slot) in out.iter_mut().enumerate().take(self.ncols) {
            let mut pos = ring.acc_zero();
            let mut neg = ring.acc_zero();
            for &r in &self.t_pos_idx[self.t_pos_off[j]..self.t_pos_off[j + 1]] {
                ring.acc_add(&mut pos, y[r as usize]);
            }
            for &r in &self.t_neg_idx[self.t_neg_off[j]..self.t_neg_off[j + 1]] {
                ring.acc_add(&mut neg, y[r as usize]);
            }
            for &(r, coeff) in &self.t_gen_idx[self.t_gen_off[j]..self.t_gen_off[j + 1]] {
                if coeff > 0 {
                    ring.acc_add_scaled(&mut pos, y[r as usize], coeff as u32);
                } else {
                    ring.acc_add_scaled(&mut neg, y[r as usize], coeff.unsigned_abs());
                }
            }
            *slot = ring.acc_finish(pos, neg);
        }
    }
}

enum CgIter<E> {
    Continue(E),
    ZeroResidual,
    Breakdown,
}

/// One Conjugate Gradient step on `B = A^T D A` (never inlined, for wasm tier-up).
#[inline(never)]
#[allow(clippy::too_many_arguments)]
fn cg_step<R: ModRing>(
    ring: R,
    csr: &SplitCsr,
    diag: &[R::Elem],
    rr: R::Elem,
    z: &mut [R::Elem],
    r: &mut [R::Elem],
    p: &mut [R::Elem],
    q: &mut [R::Elem],
    tmp: &mut [R::Elem],
) -> CgIter<R::Elem> {
    let zero = ring.zero();
    let nrows = csr.nrows;
    let ncols = csr.ncols;

    csr.matvec_a(ring, p, tmp);
    for i in 0..nrows {
        tmp[i] = ring.mul(tmp[i], diag[i]);
    }
    csr.matvec_at(ring, tmp, q);

    let mut pq = zero;
    for (&pi, &qi) in p.iter().zip(q.iter()) {
        pq = ring.add(pq, ring.mul(pi, qi));
    }
    let Some(pq_inv) = ring.inv(pq) else {
        return CgIter::Breakdown;
    };
    let alpha = ring.mul(rr, pq_inv);

    let mut all_zero = true;
    let mut rr_new = zero;
    for j in 0..ncols {
        z[j] = ring.add(z[j], ring.mul(alpha, p[j]));
        let rj = ring.sub(r[j], ring.mul(alpha, q[j]));
        r[j] = rj;
        if rj != zero {
            all_zero = false;
            rr_new = ring.add(rr_new, ring.mul(rj, rj));
        }
    }
    if all_zero {
        return CgIter::ZeroResidual;
    }
    let Some(rr_inv) = ring.inv(rr) else {
        return CgIter::Breakdown;
    };
    if rr_new == zero {
        return CgIter::Breakdown;
    }
    let beta = ring.mul(rr_new, rr_inv);
    for j in 0..ncols {
        p[j] = ring.add(r[j], ring.mul(beta, p[j]));
    }
    CgIter::Continue(rr_new)
}

/// Sparse Conjugate Gradient (Lanczos) over `R` on `B = A^T D A` to find a
/// nonzero vector `x` with `A x = 0`.
fn solve_core_cg<R: ModRing>(
    ring: R,
    rows: &[&Vec<(usize, i32)>],
    ncols: usize,
    held: &mut Held,
) -> Result<Vec<R::Elem>, GsieveError> {
    let mark = held.used();
    let csr = SplitCsr::build(rows, ncols, held)?;
    let nrows = csr.nrows;
    let zero = ring.zero();

    let mut diag = held.filled(zero, nrows)?;
    let mut y = held.filled(zero, ncols)?;
    let mut tmp = held.filled(zero, nrows)?;
    let mut b = held.filled(zero, ncols)?;
    let mut z = held.filled(zero, ncols)?;
    let mut r = held.filled(zero, ncols)?;
    let mut p = held.filled(zero, ncols)?;
    let mut q = held.filled(zero, ncols)?;
    let mut x = held.filled(zero, ncols)?;

    for attempt in 0..8u64 {
        sagebrush_interrupt::check_coarse();
        let mut rng = SplitMix64::new(0x9E37_79B9_7F4A_7C15 ^ (attempt << 32) ^ (ncols as u64));
        for d in &mut diag {
            *d = ring.random_nonzero(&mut rng);
        }
        for yi in &mut y {
            *yi = ring.random_nonzero(&mut rng);
        }

        // b = A^T (D (A y))
        csr.matvec_a(ring, &y, &mut tmp);
        if tmp.iter().all(|&v| v == zero) {
            drop((csr, diag, tmp, b, z, r, p, q, x));
            held.settle(mark + bytes::<R::Elem>(y.capacity()));
            return Ok(y);
        }
        for i in 0..nrows {
            tmp[i] = ring.mul(tmp[i], diag[i]);
        }
        csr.matvec_at(ring, &tmp, &mut b);

        z.fill(zero);
        r.copy_from_slice(&b);
        p.copy_from_slice(&b);

        let mut rr = zero;
        for &ri in &r {
            rr = ring.add(rr, ring.mul(ri, ri));
        }
        if rr == zero {
            continue;
        }

        for iter in 0..=(ncols + 2) {
            if iter & 7 == 0 {
                sagebrush_interrupt::check_coarse();
            } else {
                sagebrush_interrupt::check();
            }
            match cg_step(ring, &csr, &diag, rr, &mut z, &mut r, &mut p, &mut q, &mut tmp) {
                CgIter::Continue(rr_new) => rr = rr_new,
                CgIter::Breakdown => break,
                CgIter::ZeroResidual => {
                    // Candidate kernel vector: x = y - z
                    let mut nonzero = false;
                    for j in 0..ncols {
                        let xj = ring.sub(y[j], z[j]);
                        if xj != zero {
                            nonzero = true;
                        }
                        x[j] = xj;
                    }
                    if !nonzero {
                        break;
                    }
                    // Direct verification: A x == 0
                    csr.matvec_a(ring, &x, &mut tmp);
                    if tmp.iter().all(|&v| v == zero) {
                        drop((csr, diag, y, tmp, b, z, r, p, q));
                        held.settle(mark + bytes::<R::Elem>(x.capacity()));
                        return Ok(x);
                    }
                    break;
                }
            }
        }
    }

    drop((csr, diag, y, tmp, b, z, r, p, q, x));
    held.settle(mark);
    Err(GsieveError::RankDeficient)
}

/// Tightened dense forward elimination + back-substitution over `R`, used for
/// small cores (`kcols <= DENSE_THRESHOLD`).
#[inline(never)]
fn solve_core_dense<R: ModRing>(
    ring: R,
    rows: &[&Vec<(usize, i32)>],
    kcols: usize,
    held: &mut Held,
) -> Result<Vec<R::Elem>, GsieveError> {
    let mark = held.used();
    let nrows = rows.len();
    let zero = ring.zero();
    let mut mat = held.filled(zero, nrows * kcols)?;
    for (ri, r) in rows.iter().enumerate() {
        let base = ri * kcols;
        for &(c, coeff) in r.iter() {
            let v = ring.to_mont_i64(coeff as i64);
            mat[base + c] = ring.add(mat[base + c], v);
        }
    }

    let mut col_pivot_row = held.filled(usize::MAX, kcols)?;
    let mut pivot_of_row: Vec<usize> = held.vec(kcols)?;
    let mut rank = 0usize;

    for col in 0..kcols {
        sagebrush_interrupt::check();
        let mut sel = None;
        for r in rank..nrows {
            if mat[r * kcols + col] != zero {
                sel = Some(r);
                break;
            }
        }
        let r = match sel {
            Some(r) => r,
            None => continue,
        };
        if r != rank {
            let b1 = rank * kcols;
            let b2 = r * kcols;
            for c in col..kcols {
                mat.swap(b1 + c, b2 + c);
            }
        }
        let piv = mat[rank * kcols + col];
        let Some(inv) = ring.inv(piv) else {
            drop((mat, col_pivot_row, pivot_of_row));
            held.settle(mark);
            return Err(GsieveError::Internal("non-invertible pivot (ell not prime?)".into()));
        };
        let piv_base = rank * kcols;
        mat[piv_base + col] = ring.one();
        for c in (col + 1)..kcols {
            let v = mat[piv_base + c];
            if v != zero {
                mat[piv_base + c] = ring.mul(v, inv);
            }
        }
        // Forward elimination only (rows below rank), skipping zero pivot entries.
        for rr in (rank + 1)..nrows {
            let rr_base = rr * kcols;
            let f = mat[rr_base + col];
            if f == zero {
                continue;
            }
            mat[rr_base + col] = zero;
            for c in (col + 1)..kcols {
                let pv = mat[piv_base + c];
                if pv != zero {
                    let sub = ring.mul(f, pv);
                    mat[rr_base + c] = ring.sub(mat[rr_base + c], sub);
                }
            }
        }
        col_pivot_row[col] = rank;
        pivot_of_row.push(col);
        rank += 1;
        if rank == nrows {
            break;
        }
    }

    let mut free_c = None;
    for (c, &pr) in col_pivot_row.iter().enumerate() {
        if pr == usize::MAX {
            if free_c.is_some() {
                drop((mat, col_pivot_row, pivot_of_row));
                held.settle(mark);
                return Err(GsieveError::RankDeficient);
            }
            free_c = Some(c);
        }
    }
    let Some(free_c) = free_c else {
        drop((mat, col_pivot_row, pivot_of_row));
        held.settle(mark);
        return Err(GsieveError::RankDeficient);
    };

    // O(kcols^2) back-substitution.
    let mut kernel = held.filled(zero, kcols)?;
    kernel[free_c] = ring.one();
    for (row_idx, &pc) in pivot_of_row.iter().enumerate().rev() {
        let base = row_idx * kcols;
        let mut sum = zero;
        for c in (pc + 1)..kcols {
            let mval = mat[base + c];
            if mval != zero && kernel[c] != zero {
                sum = ring.add(sum, ring.mul(mval, kernel[c]));
            }
        }
        kernel[pc] = ring.neg(sum);
    }
    drop((mat, col_pivot_row, pivot_of_row));
    held.settle(mark + bytes::<R::Elem>(kernel.capacity()));
    Ok(kernel)
}

/// Solve for the right kernel over an arbitrary [`ModRing`], returning
/// Montgomery-form kernel entries indexed by column `0..ncol`.
pub fn solve_kernel_ring<R: ModRing>(
    relations: &[Relation],
    ncol: usize,
    ring: R,
    held: &mut Held,
) -> Result<Vec<Option<R::Elem>>, GsieveError> {
    let mark = held.used();
    let sge = sge_reduce(relations, held)?;
    let kcols = sge.core_cols.len();
    let total_cols = ncol.max(sge.n_orig_cols);

    let core_res = if kcols <= DENSE_THRESHOLD {
        let trimmed = trim_excess_rows(&sge.core_rows, kcols, 64, held)?;
        let res = solve_core_dense(ring, &trimmed, kcols, held);
        let trimmed_len = trimmed.len();
        held.drop_vec(trimmed);
        match res {
            Ok(k) => Ok(k),
            Err(GsieveError::Memory(e)) => Err(GsieveError::Memory(e)),
            Err(_) if trimmed_len < sge.core_rows.len() => {
                let mut all = held.vec(sge.core_rows.len())?;
                all.extend(sge.core_rows.iter());
                let res2 = solve_core_dense(ring, &all, kcols, held);
                held.drop_vec(all);
                res2
            }
            Err(e) => Err(e),
        }
    } else {
        let trimmed = trim_excess_rows(&sge.core_rows, kcols, 40, held)?;
        let res = solve_core_cg(ring, &trimmed, kcols, held);
        let trimmed_len = trimmed.len();
        held.drop_vec(trimmed);
        match res {
            Ok(k) => Ok(k),
            Err(GsieveError::Memory(e)) => Err(GsieveError::Memory(e)),
            Err(_) if trimmed_len < sge.core_rows.len() => {
                let mut all = held.vec(sge.core_rows.len())?;
                all.extend(sge.core_rows.iter());
                let res2 = solve_core_cg(ring, &all, kcols, held);
                held.drop_vec(all);
                res2
            }
            Err(e) => Err(e),
        }
    };
    let core_kernel = match core_res {
        Ok(k) => k,
        Err(e) => {
            drop(sge);
            held.settle(mark);
            return Err(e);
        }
    };

    let mut solved: Vec<Option<R::Elem>> = match held.filled(None, total_cols) {
        Ok(v) => v,
        Err(e) => {
            drop((core_kernel, sge));
            held.settle(mark);
            return Err(GsieveError::Memory(e));
        }
    };
    for (j, &orig_col) in sge.core_cols.iter().enumerate() {
        solved[orig_col] = Some(core_kernel[j]);
    }
    held.drop_vec(core_kernel);

    // Back-substitute eliminated columns in reverse order.
    for (elim_col, row) in sge.backsub.iter().rev() {
        let mut elim_coeff = 0i64;
        let mut sum = ring.zero();
        let mut ok = true;
        for &(c, coeff) in row {
            if c == *elim_col {
                elim_coeff = coeff;
            } else if let Some(val) = solved[c] {
                let term = if coeff.abs() <= i32::MAX as i64 {
                    ring.mul_i32(val, coeff as i32)
                } else {
                    ring.mul(val, ring.to_mont_i64(coeff))
                };
                sum = ring.add(sum, term);
            } else {
                ok = false;
                break;
            }
        }
        if !ok || elim_coeff == 0 {
            continue;
        }
        let val = if elim_coeff == 1 {
            ring.neg(sum)
        } else if elim_coeff == -1 {
            sum
        } else {
            match ring.inv(ring.to_mont_i64(elim_coeff)) {
                Some(inv) => ring.mul(ring.neg(sum), inv),
                None => continue,
            }
        };
        solved[*elim_col] = Some(val);
    }

    drop(sge);
    held.settle(mark + bytes::<Option<R::Elem>>(solved.capacity()));
    Ok(solved)
}

/// Solve for the (unnormalized) kernel modulo odd prime `ell < 2^256`,
/// dispatching to `Mont64`, `Mont128`, `Mont192`, or `Mont256` by bit width.
pub fn solve_kernel_u256(
    relations: &[Relation],
    ncol: usize,
    ell: U256,
    held: &mut Held,
) -> Result<Vec<Option<U256>>, GsieveError> {
    let mark = held.used();
    let out = if let Some(e64) = ell.to_u64() {
        let mont = Mont64::new(e64);
        let k = solve_kernel_ring(relations, ncol, mont, held)?;
        let mut out = held.vec(k.len())?;
        out.extend(k.iter().map(|v| v.map(|x| U256::from_u64(mont.from_mont(x)))));
        held.drop_vec(k);
        out
    } else if let Some(e128) = ell.to_u128() {
        let mont = Mont128::new(e128);
        let k = solve_kernel_ring(relations, ncol, mont, held)?;
        let mut out = held.vec(k.len())?;
        out.extend(k.iter().map(|v| v.map(|x| U256::from_u128(mont.from_mont(x)))));
        held.drop_vec(k);
        out
    } else if ell.fits_192() {
        let mont = Mont192::new(ell);
        let k = solve_kernel_ring(relations, ncol, mont, held)?;
        let mut out = held.vec(k.len())?;
        out.extend(k.iter().map(|v| v.map(|x| mont.from_mont(x))));
        held.drop_vec(k);
        out
    } else {
        let mont = Mont256::new(ell);
        let k = solve_kernel_ring(relations, ncol, mont, held)?;
        let mut out = held.vec(k.len())?;
        out.extend(k.iter().map(|v| v.map(|x| mont.from_mont(x))));
        held.drop_vec(k);
        out
    };
    held.settle(mark + bytes::<Option<U256>>(out.capacity()));
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn solve_kernel(relations: &[Relation], ncol: usize, ell: u128) -> Result<Vec<Option<u128>>, GsieveError> {
        let mut held = super::super::tests::held();
        let base = held.used();
        let k = solve_kernel_u256(relations, ncol, U256::from_u128(ell), &mut held)?;
        assert_eq!(held.used() - base, bytes::<Option<U256>>(k.capacity()));
        Ok(k.into_iter().map(|v| v.map(|x| x.to_u128().unwrap())).collect())
    }

    #[test]
    fn tiny_kernel() {
        let ell = 101u128;
        let rels: Vec<Relation> = vec![
            vec![(0, 1), (1, -1)],
            vec![(1, 1), (2, -1)],
            vec![(0, 1), (2, -1)],
            vec![(0, 2), (1, -1), (2, -1)],
        ];
        let k = solve_kernel(&rels, 3, ell).unwrap();
        let v0 = k[0].unwrap();
        assert_eq!(k[1], Some(v0));
        assert_eq!(k[2], Some(v0));
        assert_ne!(v0, 0);
    }

    #[test]
    fn sparse_cg_kernel_matches_planted() {
        // Build a synthetic 220-col sparse system (above DENSE_THRESHOLD) with
        // a known 1D right kernel x_j = (j + 1) mod ell.
        let ell: u128 = 1_000_000_007;
        let n = 220usize;
        let mut rng = SplitMix64::new(42);
        let mut rels: Vec<Relation> = Vec::new();
        for i in 0..n {
            let j = (i + 1) % n;
            let k = (i + 7) % n;
            let a = (i + 2) % n;
            let b = (j + n - 2) % n;
            if i != j && a != b && (i + 1) + (j + 1) == (a + 1) + (b + 1) {
                rels.push(vec![(i, 1), (j, 1), (a, -1), (b, -1)]);
            }
            let c = (i + 3) % n;
            let d = (k + n - 3) % n;
            if (i + 1) + (k + 1) == (c + 1) + (d + 1) {
                rels.push(vec![(i, 1), (k, 1), (c, -1), (d, -1)]);
            }
        }
        for _ in 0..600 {
            let i = (rng.next_u64() as usize) % (n - 4);
            let d1 = 1 + (rng.next_u64() as usize) % ((n - 1 - i).min(30));
            let j = i + d1;
            let a = (rng.next_u64() as usize) % (n - d1);
            let b = a + d1;
            if i != a {
                rels.push(vec![(j, 1), (i, -1), (b, -1), (a, 1)]);
            }
        }
        rels.push(vec![(1, 1), (0, -2)]);
        rels.push(vec![(2, 1), (0, -3)]);
        let k = solve_kernel(&rels, n, ell).unwrap();
        let mont = Mont64::new(ell as u64);
        let x0 = k[0].unwrap();
        assert_ne!(x0, 0);
        for (c, slot) in k.iter().enumerate().take(n) {
            let want = mont.from_mont(mont.mul(mont.to_mont(x0 as u64), mont.to_mont((c + 1) as u64))) as u128;
            assert_eq!(*slot, Some(want), "mismatch at col {c}");
        }
    }
}
