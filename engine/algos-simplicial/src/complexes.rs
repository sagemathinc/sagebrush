//! Simplicial complexes (engine/algo-simplicial-simplicial), for lib/sagebrush/simplicial.py.
//!
//! A complex is its facets, in any order and with contained ones allowed, as two uint32 arrays: the vertices of all of them in a
//! row, and for each where its vertices end.  Lists of simplices are given back in the same form.

use algohost::*;
use std::cell::Cell;
use simplicial::{Coeff, Complex, Ctx, Error, Limits};

const LARGE: i32 = own(0);
const REPEATED: i32 = own(1);
const NOT_PRIME: i32 = own(2);

/// Words of 8 bytes a call may take before it asks for more.
fn first_words(entries: f64) -> f64 {
    65536.0 + 32.0 * entries
}

fn need(len: &[f64]) -> Need {
    let bytes = 16.0 * first_words(len.iter().sum());
    Need { work: bytes, largest: bytes, results: 0.0 }
}

thread_local! {
    /// The bytes this call may take, as far as it has asked.
    static ASKED: Cell<f64> = const { Cell::new(0.0) };
}

/// Ask the host for so many bytes in all, unless they were granted before.
fn ask(bytes: f64) -> Result<(), i32> {
    if bytes <= ASKED.get() {
        return Ok(());
    }
    ASKED.set(bytes);
    if room(&Need { work: bytes, largest: bytes / 4.0, results: 0.0 }) { Ok(()) } else { Err(STOPPED) }
}

/// Room for n more, exactly: when the heap has no piece for them, the host is asked for twice as much as before.
fn fit<T>(v: &mut Vec<T>, n: usize) -> Result<(), i32> {
    while v.try_reserve_exact(n).is_err() {
        ask(2.0 * ASKED.get().max((n * size_of::<T>()) as f64))?;
    }
    Ok(())
}

/// What the crate's function gives.  How much it needs shows only while it runs: when what it may take is used up, the host is
/// asked for more, and it begins again.  (The room grows fourfold, so all the beginnings together cost less than the end.)
/// The words are what it holds at one time.  The heap takes more, since what is given back lies in pieces: twice as much is asked
/// for, and when that is too little for some vector, twice that.  So it ends only when it is done or the host has no more.
fn grown<T>(entries: f64, f: impl Fn(&mut Ctx) -> simplicial::Result<T>) -> Result<T, i32> {
    let (mut words, mut pieces) = (first_words(entries), 16.0);
    loop {
        let limits = Limits { max_faces: u64::MAX, max_words: words as u64 };
        match f(&mut Ctx::new(limits, &mut stop)) {
            Ok(x) => return Ok(x),
            Err(e @ (Error::MemoryLimit { .. } | Error::OutOfMemory)) => {
                if matches!(e, Error::OutOfMemory) {
                    pieces *= 2.0;
                } else {
                    words *= if words < 1.6e7 { 4.0 } else { 1.5 };
                }
                ask(pieces * words)?;
            }
            Err(Error::Cancelled) => return Err(STOPPED),
            Err(Error::TooLarge | Error::TooManyFaces { .. }) => return Err(LARGE),
            Err(Error::RepeatedVertex(_)) => return Err(REPEATED),
            Err(Error::NotPrime(_)) => return Err(NOT_PRIME),
            Err(Error::VertexClash(_) | Error::MissingLabel(_) | Error::NotInjective(_)) => return Err(HOST),
        }
    }
}

/// The complex in the arrays i and i + 1, and how many numbers these hold.
fn complex(call: &mut Call, i: usize) -> Result<(Complex, f64), i32> {
    let (ends, vertices) = (call.u32s(i)?, call.u32s(i + 1)?);
    if i == 0 {
        ASKED.set(16.0 * first_words((ends.len() + vertices.len()) as f64));
    }
    let mut facets: Vec<Vec<u32>> = Vec::new();
    fit(&mut facets, ends.len())?;
    let mut start = 0;
    for &end in &ends {
        let from = vertices.get(start..end as usize).ok_or(HOST)?;
        let mut f = Vec::new();
        fit(&mut f, from.len())?;
        f.extend_from_slice(from);
        facets.push(f);
        start = end as usize;
    }
    let entries = (ends.len() + vertices.len()) as f64;
    Ok((grown(entries, |ctx| Complex::from_facets(&facets, ctx))?, entries))
}

/// Give a list of simplices: where each ends, and the vertices.
fn give<'a>(call: &mut Call, list: impl Iterator<Item = &'a Vec<u32>> + Clone) -> Result<(), i32> {
    let (mut ends, mut row) = (Vec::new(), Vec::new());
    fit(&mut ends, list.clone().count())?;
    fit(&mut row, list.clone().map(Vec::len).sum())?;
    for s in list {
        row.extend_from_slice(s);
        ends.push(row.len() as u32);
    }
    let (n, m) = (ends.len(), row.len());
    call.give(Array::U32(ends), &[n])?;
    call.give(Array::U32(row), &[m])
}

/// The facets, sorted, without those contained in others.
pub const FACETS: Kernel = Kernel {
    name: "facets",
    what: "the facets of a simplicial complex",
    need: |_, len| need(len),
    run: |call| {
        let (k, _) = complex(call, 0)?;
        give(call, k.facets().iter())
    },
};

/// The faces of a dimension, in lexicographic order.  Number: the dimension, -1 for the empty face.
pub const FACES: Kernel = Kernel {
    name: "faces",
    what: "the faces of a simplicial complex",
    need: |_, len| need(len),
    run: |call| {
        let [d] = call.numbers()?;
        let (k, entries) = complex(call, 0)?;
        let faces = grown(entries, |ctx| k.faces(d as i32, ctx))?;
        give(call, faces.iter())
    },
};

/// How many faces there are of each dimension, from -1 on.
pub const COUNTS: Kernel = Kernel {
    name: "counts",
    what: "the numbers of faces of a simplicial complex",
    need: |_, len| need(len),
    run: |call| {
        let (k, entries) = complex(call, 0)?;
        let f = grown(entries, |ctx| k.f_vector(ctx))?;
        call.give_f64s(f.into_iter().map(|n| n as f64).collect())
    },
};

/// The matrix of the boundary map from the chains of a dimension.  Numbers: the dimension; 1 if the empty face counts (reduced).
/// Gives [rows, columns], where each column's entries end, their rows, and the entries (1 or -1).
pub const BOUNDARY: Kernel = Kernel {
    name: "boundary",
    what: "a boundary matrix of a simplicial complex",
    need: |_, len| need(len),
    run: |call| {
        let [d, reduced] = call.numbers()?;
        let (k, entries) = complex(call, 0)?;
        let m = grown(entries, |ctx| k.boundary(d as i32, reduced != 0.0, ctx))?;
        let size = m.columns.iter().map(Vec::len).sum();
        let (mut ends, mut rows, mut values) = (Vec::new(), Vec::new(), Vec::new());
        fit(&mut ends, m.cols)?;
        fit(&mut rows, size)?;
        fit(&mut values, size)?;
        for c in &m.columns {
            for &(r, x) in c {
                rows.push(r);
                values.push(x as f64);
            }
            ends.push(rows.len() as u32);
        }
        call.give_f64s(vec![m.rows as f64, m.cols as f64])?;
        call.give(Array::U32(ends), &[m.cols])?;
        call.give(Array::U32(rows), &[size])?;
        call.give_f64s(values)
    },
};

/// The homology groups.  Numbers: the two halves of p (0 for the integers); 1 for reduced homology.  Gives the ranks, from
/// degree 0 or, reduced, from -1 on; how many torsion coefficients each group has; where the digits of each end; and the digits in
/// base 2^32, the least first.
pub const HOMOLOGY: Kernel = Kernel {
    name: "homology",
    what: "the homology of a simplicial complex",
    need: |_, len| need(len),
    run: |call| {
        let [low, high, reduced] = call.numbers()?;
        let p = (high as u64) << 32 | low as u64;
        let (k, entries) = complex(call, 0)?;
        let h = grown(entries, |ctx| k.homology(if p == 0 { Coeff::Z } else { Coeff::Fp(p) }, reduced != 0.0, ctx))?;
        call.give_f64s(h.groups.iter().map(|g| g.rank as f64).collect())?;
        call.give_u32s(h.groups.iter().map(|g| g.torsion.len()).collect())?;
        let (mut ends, mut digits) = (Vec::new(), Vec::new());
        let torsion = || h.groups.iter().flat_map(|g| &g.torsion);
        fit(&mut ends, torsion().count())?;
        fit(&mut digits, torsion().map(|t| 2 * t.words().len()).sum())?;
        for t in torsion() {
            digits.extend(t.words().iter().flat_map(|&w| [w as u32, (w >> 32) as u32]));
            ends.push(digits.len() as u32);
        }
        let (n, m) = (ends.len(), digits.len());
        call.give(Array::U32(ends), &[n])?;
        call.give(Array::U32(digits), &[m])
    },
};

/// The product of two complexes.  Gives its facets, and for each of its vertices 0, 1, .. the pair it stands for.
pub const PRODUCT: Kernel = Kernel {
    name: "product",
    what: "the product of two simplicial complexes",
    need: |_, len| need(len),
    run: |call| {
        let ((k, n), (l, m)) = (complex(call, 0)?, complex(call, 2)?);
        let (product, pairs) = grown(n + m, |ctx| k.product(&l, ctx))?;
        give(call, product.facets().iter())?;
        drop(product);
        let (rows, mut row) = (pairs.len(), Vec::new());
        fit(&mut row, 2 * rows)?;
        row.extend(pairs.iter().flat_map(|&(a, b)| [a, b]));
        call.give(Array::U32(row), &[rows, 2])
    },
};

/// Elementary collapses until there is no free face.  Gives the facets left, the free faces in the order they went, and the face
/// that went with each.
pub const COLLAPSE: Kernel = Kernel {
    name: "collapse",
    what: "the collapses of a simplicial complex",
    need: |_, len| need(len),
    run: |call| {
        let (k, entries) = complex(call, 0)?;
        let c = grown(entries, |ctx| k.collapse(ctx))?;
        give(call, c.complex.facets().iter())?;
        give(call, c.pairs.iter().map(|p| &p.0))?;
        give(call, c.pairs.iter().map(|p| &p.1))
    },
};
