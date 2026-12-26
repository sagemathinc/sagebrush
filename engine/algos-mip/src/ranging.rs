//! Ranging of a linear program at an optimal basis (engine/algo-mip-ranging), for lib/_packs/mip_ranging.py.

use algohost::*;
use nu_lp_ranging::{Basis, Error, Ext, Lp, Options, Range, Ranging, Side, Status, Var};

fn code(e: Error) -> i32 {
    match e {
        Error::Cancelled => STOPPED,
        Error::Singular => own(0),
        Error::PrimalInfeasible(..) => own(1),
        Error::DualInfeasible(_) => own(2),
        Error::Overflow => own(3),
        // the Python file sends finite numbers, bounds in order and as many basic variables as rows
        _ => HOST,
    }
}

fn bound(x: &f64) -> Ext<f64> {
    if *x == f64::INFINITY {
        Ext::PosInf
    } else if *x == f64::NEG_INFINITY {
        Ext::NegInf
    } else {
        Ext::Fin(*x)
    }
}

fn number(x: &Ext<f64>) -> f64 {
    match x {
        Ext::NegInf => f64::NEG_INFINITY,
        Ext::Fin(x) => *x,
        Ext::PosInf => f64::INFINITY,
    }
}

/// The intervals of single data on which a basis stays optimal, for the program: minimize c'x, with the n columns x and the
/// m rows Ax between their bounds.  Variables are numbered columns first, then rows.  Arrays: c; A by columns (starts and
/// rows, uint32; values); the lower and the upper bounds of all variables (infinite: none); their statuses (uint8: 0 basic,
/// 1 at the lower bound, 2 at the upper one, 3 free at zero); the questions' kinds (uint8: 0 the cost, 1 the lower bound,
/// 2 the upper one, 3 both, where they are equal) and variables (uint32).  Numbers: n, m, how many columns are basic.
/// Results: a row for each question, [lower end, upper end, the optimal value at each, its slope]; 1 where rounding may
/// have decided an answer (uint8).
pub const RANGING: Kernel = Kernel {
    name: "ranging",
    what: "Sensitivity analysis of a linear program",
    // With e = the entries of A, v = n + m, k the basic columns; a double-double has 16 bytes, an entry of a sparse row 24, a
    // Vec's header 12, and a Vec that grew by pushes has room for twice its numbers, at least 4 (and its former, smaller
    // buffers, together no more than that, may be holes).
    // - The program: as f64 with bounds of 16 bytes, and as double-doubles with bounds of 24, twice: 24 e + 152 v.
    // - The factors: a basic row is a column of the basis with one entry, and those are eliminated first, without
    //   changing another row.  So entries that weren't there arise only in a square of k rows and columns: the rows at work
    //   (which become U) grow to 2 * 24 k^2, with their holes 3 * 24 k^2; L has half of the square and so has U by columns, 24 k^2 each
    //   with their room and 12 k^2 of holes each; the pattern 4 * 3 k^2; the lists of single entries less than 6 k^2.  The entries of
    //   A in the basis are in its columns, the rows, the pattern and U by columns: 3 * (24 + 24 + 4 + 24) e at most.
    // - A row of the basis has seven Vecs (12 of header, 8 of the allocator's, 4 entries of room) and 150 bytes in lists.
    // - Values and prices with their sizes: 64 v kept; two sets more at work, 64 v; the conditions of a ratio test
    //   (40 bytes, by pushes) 120 v; the vectors of the solves, 120 m.
    need: |x, len| {
        let (&[_, m, k], &[_, _, _, e, v, _, _, q, _]) = (x, len) else { return Need::default() };
        Need {
            work: 150.0 * k * k + 252.0 * e + 420.0 * v + 1100.0 * m + 41.0 * q,
            largest: (80.0 * v).max(48.0 * (k + 4.0)).max(16.0 * e).max(40.0 * q),
            results: 41.0 * q,
        }
    },
    run: |call| {
        let [n, m, k] = call.numbers()?.map(|x| x as usize);
        let (c, ptr, idx, val) = (call.f64s(0)?, call.u32s(1)?, call.u32s(2)?, call.f64s(3)?);
        let (lo, up, status) = (call.f64s(4)?, call.f64s(5)?, call.u8s(6)?);
        let (kinds, which) = (call.u8s(7)?, call.u32s(8)?);
        if c.len() != n || lo.len() != n + m || up.len() != n + m || status.len() != n + m || kinds.len() != which.len() {
            return Err(HOST);
        }
        let statuses = |s: &[u8]| s.iter().map(|&s| [Status::Basic, Status::Lower, Status::Upper, Status::Free].get(s as usize).copied()).collect::<Option<Vec<_>>>().ok_or(HOST);
        let (cols, rows) = status.split_at(n);
        let basis = Basis { cols: statuses(cols)?, rows: statuses(rows)? };
        // (what the call was admitted for)
        if basis.cols.iter().filter(|&&s| s == Status::Basic).count() != k {
            return Err(HOST);
        }
        let bounds = |v: &[f64]| v.iter().map(bound).collect::<Vec<_>>();
        let whole = |v: Vec<u32>| v.into_iter().map(|i| i as usize).collect::<Vec<_>>();
        let lp = Lp { rows: m, c, ptr: whole(ptr), idx: whole(idx), val, rl: bounds(&lo[n..]), ru: bounds(&up[n..]), l: bounds(&lo[..n]), u: bounds(&up[..n]) };
        let options = Options { exchange: false, ..Options::default() };
        let ranging = Ranging::new(&lp, &basis, options, &stop).map_err(code)?;
        let (mut ends, mut doubts) = (Vec::with_capacity(5 * kinds.len()), Vec::with_capacity(kinds.len()));
        for (&kind, &i) in kinds.iter().zip(&which) {
            let i = i as usize;
            let var = if i < n { Var::Col(i) } else { Var::Row(i - n) };
            let r: Range<f64> = match kind {
                0 => ranging.cost(i),
                1 => ranging.side(var, Side::Lower),
                2 => ranging.side(var, Side::Upper),
                3 => ranging.side(var, Side::Both),
                _ => return Err(HOST),
            }
            .map_err(code)?;
            ends.extend([number(&r.lo.value), number(&r.hi.value), number(&r.lo.objective), number(&r.hi.objective), r.slope]);
            doubts.push(u8::from(r.doubtful));
        }
        call.give(Array::F64(ends), &[kinds.len(), 5])?;
        call.give(Array::U8(doubts), &[kinds.len()])
    },
};
