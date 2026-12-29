//! The dense singular value decomposition (engine/algo-linear-svd-dense), for lib/_packs/linear_svd_dense.py.

use algohost::*;
use svd_dense::{svd, Mat, Method, Scalar, SvdError, Vectors, C64};

fn code(e: SvdError) -> i32 {
    match e {
        SvdError::Cancelled => STOPPED,
        SvdError::TooLarge => MEMORY,
        SvdError::NotFinite => own(0),
        SvdError::NoConvergence => own(1),
        SvdError::Shape | SvdError::Empty | SvdError::Range => HOST,
    }
}

/// Moving numbers between rows and columns: how many go between two polls.
const PIECE: usize = 1 << 20;
/// Polls at the first of the columns that begin a piece.
fn poll(column: usize, len: usize) -> Result<(), i32> {
    if column % (PIECE / len + 1) == 0 && stop() { Err(STOPPED) } else { Ok(()) }
}

fn zeros<T: Clone + Default>(n: usize) -> Result<Vec<T>, i32> {
    let mut v = Vec::new();
    v.try_reserve_exact(n).map_err(|_| MEMORY)?;
    v.resize(n, T::default());
    Ok(v)
}

/// What the numbers of a stack of matrices say.
struct Stack {
    count: usize,
    rows: usize,
    columns: usize,
    vectors: Vectors,
    method: Method,
}

/// U, s and V^H of each matrix.  An entry is one number of `a`, or two for a complex one; so are those of U and V^H.
fn stack<T: Scalar>(call: &mut Call, a: Vec<f64>, x: Stack) -> Result<(), i32> {
    let (count, m, n, parts) = (x.count, x.rows, x.columns, if T::COMPLEX { 2 } else { 1 });
    let each = m * n * parts;
    if m == 0 || n == 0 || count == 0 || a.len() != count * each {
        return Err(HOST);
    }
    let k = m.min(n);
    let (left, right) = match x.vectors {
        Vectors::None => (0, 0),
        Vectors::Thin => (k, k),
        Vectors::Full => (m, n),
    };
    let mut values = zeros::<f64>(count * k)?;
    let (mut us, mut vhs) = (Vec::new(), Vec::new());
    let mut a = Some(a);
    for i in 0..count {
        let given = a.as_deref().ok_or(HOST)?;
        let of = &given[i * each..(i + 1) * each];
        let mut by_columns = zeros::<T>(m * n)?;
        for (j, column) in by_columns.chunks_exact_mut(m).enumerate() {
            poll(j, m)?;
            for (r, y) in column.iter_mut().enumerate() {
                let at = (r * n + j) * parts;
                *y = T::from_parts(of[at], if T::COMPLEX { of[at + 1] } else { 0.0 });
            }
        }
        if i + 1 == count {
            a = None;
        }
        let matrix = Mat::new(m, n, by_columns).map_err(code)?;
        let found = svd(&matrix, x.vectors, x.method, &stop).map_err(code)?;
        drop(matrix);
        values[i * k..(i + 1) * k].copy_from_slice(&found.s);
        let (Some(u), Some(v)) = (found.u, found.v) else { continue };
        if i == 0 {
            // (only now, so that one matrix alone doesn't carry them through its decomposition)
            us = zeros::<f64>(count * m * left * parts)?;
        }
        let to = &mut us[i * m * left * parts..(i + 1) * m * left * parts];
        for (j, column) in u.data().chunks_exact(m).enumerate() {
            poll(j, m)?;
            for (r, y) in column.iter().enumerate() {
                let at = (r * left + j) * parts;
                to[at] = y.re();
                if T::COMPLEX {
                    to[at + 1] = y.im();
                }
            }
        }
        drop(u);
        if i == 0 {
            vhs = zeros::<f64>(count * n * right * parts)?;
        }
        // (V's columns are the rows of its transpose)
        let to = &mut vhs[i * n * right * parts..(i + 1) * n * right * parts];
        for (to, y) in to.chunks_exact_mut(parts).zip(v.data()) {
            to[0] = y.re();
            if T::COMPLEX {
                to[1] = -y.im();
            }
        }
    }
    call.give(Array::F64(values), &[count, k])?;
    if x.vectors != Vectors::None {
        call.give(Array::F64(us), &[count, m, left * parts])?;
        call.give(Array::F64(vhs), &[count, right, n * parts])?;
    }
    Ok(())
}

/// The singular value decomposition of a stack of matrices, none of them empty.  Array: the entries by rows, float64, a
/// complex one as two numbers.  Numbers: matrices, rows, columns, 1 for complex ones, the vectors (0 none, 1 the first
/// min(rows, columns), 2 all), 1 for QR iteration in place of divide and conquer.  Results: the singular values, and with
/// vectors U and V^H, by rows.
pub const SVD: Kernel = Kernel {
    name: "svd-dense",
    what: "The singular value decomposition",
    // In entries of e bytes (8, complex 16), with r >= c the sides, w the left vectors asked for on the longer side (0, c or
    // r) and y = max(w, c):
    //   all the time the matrix by columns and the copy that is reduced, 2 r c;
    //   the reduction: P's reflectors, c^2, and if QR goes first (r >= 11/6 c, complex 17/9) R as well, c^2;
    //     beside them a panel's X, Y, [V X] and [Y U], 24 (r + c) and twice that, or in the QR and in the products with Q
    //     and P a block of b <= 96 reflectors: V, V^H (b r each), T and V^H V (b^2 each) and W (b y), W once more for each
    //     time that a sum of over 2^14 terms is halved;
    //   divide and conquer (float64, 8 bytes): U and V, 2 c^2, the parts of the last merge's halves, 2 c (c + 1) or so, and
    //     the vectors of its middle matrix, 2 c^2 or so;
    //   the vectors of A: U and V of the bidiagonal matrix still, 2 c^2 float64, two factors of c^2 (QR first), then
    //     one of r w beside those two, else r w and c^2;
    //   a complex product: its factors and its result as real numbers, 2 b r, 4 r y and 2 r y float64, the last two of no
    //     more columns than one piece has, which is over 96 of them only up to 2^25 entries;
    //     (counted twice: they are made anew when a later block is longer, beside the hole that the shorter ones leave)
    //   the engine's scratch for a product, 155648 float64;
    //   lists of a few numbers for each row and column.
    // All this is live at once; the arrays before it leave holes that the later, larger ones don't fit in, up to a tenth or so of it
    // in fresh memory (measured), so half as much again but for the scratch.  And the results count beside it, for one matrix too,
    // where they are made after its decomposition: they need not fit in the holes either.
    // In a stack the second matrix's arrays need not fit in what the first one's leave, so its work counts twice.
    need: |x, _| {
        let &[count, rows, columns, complex, vectors, _] = x else { return Need::default() };
        let (e, r, c) = (if complex == 1.0 { 16.0 } else { 8.0 }, rows.max(columns), rows.min(columns));
        let w = [0.0, c, r][(vectors as usize).min(2)];
        let y = w.max(c);
        let (want, first) = (vectors != 0.0, r > c && r >= (c * if complex == 1.0 { 17.0 / 9.0 } else { 11.0 / 6.0 }).floor());
        let b = c.min(if c <= 400.0 { 32.0 } else if c <= 1000.0 { 64.0 } else { 96.0 });
        let halvings = (r / 16384.0).max(1.0).log2().ceil();
        let blocks = e * (b * (2.0 * r + 2.0 * b + (1.0 + halvings) * y)).max(if c > 32.0 { 72.0 * (r + c) } else { 0.0 });
        let piece = (r * y).min((96.0 * r).max(33554432.0));
        let product = 1245184.0 + if complex == 1.0 { 16.0 * (2.0 * r * b.max(48.0) + (4.0 * piece).max(4.0 * 96.0 * y) + 2.0 * piece) } else { 0.0 };
        let held = e * c * c * if first { 2.0 } else { 1.0 };
        let conquer = if want { held + 48.0 * c * (c + 4.0) } else { held };
        let factors = if !want {
            0.0
        } else if first {
            e * (2.0 * c * c + (2.0 * c * c).max(r * w)) + 16.0 * c * c
        } else {
            e * (2.0 * c * c + r * w) + 16.0 * c * c
        };
        let sides = if vectors == 2.0 { rows * rows + columns * columns } else if want { c * (rows + columns) } else { 0.0 };
        let results = count * (e * sides + 8.0 * c);
        let one = 1.5 * (e * 2.0 * r * c + conquer.max(factors) + blocks + 400.0 * (r + c)) + product;
        Need {
            work: results + one * if count > 1.0 { 2.0 } else { 1.0 },
            largest: (e * r * y).max(if want { 16.0 * c * (c + 1.0) } else { 0.0 }).max(if complex == 1.0 { 32.0 * piece } else { 0.0 }).max(count * e * if vectors == 2.0 { r * r } else if want { r * c } else { 1.0 }).max(8.0 * count * c).max(1245184.0),
            results,
        }
    },
    run: |call| {
        let [count, rows, columns, complex, vectors, qr] = call.numbers()?;
        let x = Stack {
            count: count as usize,
            rows: rows as usize,
            columns: columns as usize,
            vectors: match vectors as u32 {
                0 => Vectors::None,
                1 => Vectors::Thin,
                _ => Vectors::Full,
            },
            method: if qr == 1.0 { Method::QrIteration } else { Method::DivideAndConquer },
        };
        let a = call.f64s(0)?;
        if complex == 1.0 { stack::<C64>(call, a, x) } else { stack::<f64>(call, a, x) }
    },
};
