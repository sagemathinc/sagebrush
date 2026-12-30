//! Function fields over finite fields (engine/funfield), for lib/_packs/funfield.py.
//!
//! A number below 2^64 is two uint32s, the low one first.  A constant field F_p[u]/(g) is p, then the coefficients of g;
//! its elements are c_0 + c_1 p + ...  Polynomials are their coefficients, the constant term first.

use algohost::*;
use funfield_places::{bad_reductions, places, Element, Kodaira, Place, RationalField, ResidueField};

fn wide(v: &[u32]) -> Vec<u64> {
    v.chunks_exact(2).map(|c| c[0] as u64 | (c[1] as u64) << 32).collect()
}

fn narrow(v: impl IntoIterator<Item = u64>) -> Vec<u32> {
    v.into_iter().flat_map(|x| [x as u32, (x >> 32) as u32]).collect()
}

fn field(v: &[u32]) -> Result<RationalField, i32> {
    let v = wide(v);
    let (&p, g) = v.split_first().ok_or(HOST)?;
    if p < 2 || g.len() < 2 {
        return Err(HOST);
    }
    Ok(RationalField::new(ResidueField::new(p, g.to_vec()).ok_or(HOST)?))
}

/// The finite places of a degree.  Arrays: the field; the lower coefficients to begin with, or none.  Numbers: the degree,
/// how many polynomials to look at.  Results: the lower coefficients of each place's monic polynomial; where to go on, or
/// nothing at the end.
pub const PLACES: Kernel = Kernel {
    name: "places",
    what: "Listing places",
    need: |numbers, _| {
        let &[d, most] = numbers else { return Need::default() };
        // (each polynomial of d + 1 words, the list of them, and what the tests take)
        let each = 8.0 * (d + 1.0);
        Need { work: 1e6 + most * (3.0 * each + 120.0) + 4000.0 * each, largest: most * 64.0 + most * each, results: most * each }
    },
    run: |call| {
        let [d, most] = call.numbers()?;
        let (k, start) = (field(&call.u32s(0)?)?, wide(&call.u32s(1)?));
        let d = d as usize;
        if d == 0 || !(start.is_empty() || start.len() == d) {
            return Err(HOST);
        }
        let (found, next) = places(&k, d, (!start.is_empty()).then_some(start), most as usize);
        let n = found.len();
        let rows = found.into_iter().flat_map(|p| match p {
            Place::Finite(mut a) => {
                a.pop();
                a
            }
            Place::Infinite => vec![],
        });
        call.give(Array::U32(narrow(rows)), &[n, 2 * d])?;
        let next = narrow(next.unwrap_or_default());
        let n = next.len();
        call.give(Array::U32(next), &[n])
    },
};

/// The bad places of curves.  Arrays: the field; for each curve ten lengths, of a1, a2, a3, a4, a6's numerators and
/// denominators in turn; all their coefficients.  Number: the most coefficients one curve has.  Results: a row (curve, type, n, f, c, split, v of the minimal
/// discriminant, degree of the place) for each bad place, degree 0 for the infinite one; the lower coefficients of the
/// finite places' polynomials, one after another; 1 for each curve whose discriminant is 0.
pub const CURVES: Kernel = Kernel {
    name: "curves",
    what: "The reduction of curves",
    need: |numbers, len| {
        let (&[_, lengths, words], &[longest]) = (len, numbers) else { return Need::default() };
        // (one curve after another: the discriminant has at most 24 times the coefficients of a curve, and its factors
        // have not more; then the rows of all of them and the lists these come from)
        let (n, w) = (lengths / 10.0, words / 2.0);
        Need { work: 4e6 + 1500.0 * n + 6000.0 * w + 20000.0 * longest, largest: 1e6 + 2000.0 * w, results: 4.0 * n + 24.0 * w * 48.0 }
    },
    run: |call| {
        let [longest] = call.numbers()?;
        let (k, lengths, words) = (field(&call.u32s(0)?)?, call.u32s(1)?, wide(&call.u32s(2)?));
        if lengths.len() % 10 != 0 || lengths.iter().map(|&l| l as usize).sum::<usize>() != words.len() {
            return Err(HOST);
        }
        let mut at = 0;
        let mut next = |l: u32| {
            at += l as usize;
            &words[at - l as usize..at]
        };
        let mut curves: Vec<[Element; 5]> = vec![];
        for row in lengths.chunks_exact(10) {
            if row.iter().map(|&l| l as f64).sum::<f64>() > longest {
                return Err(HOST); // (the need was told from it)
            }
            let mut a = vec![];
            for l in row.chunks_exact(2) {
                let (num, den) = (next(l[0]), next(l[1]));
                a.push(k.element(num, den).ok_or(HOST)?);
            }
            curves.push(a.try_into().map_err(|_| HOST)?);
        }
        let all = bad_reductions(&k, &curves, None);
        let (mut rows, mut polys, mut singular) = (vec![], vec![], vec![]);
        for (i, bad) in all.into_iter().enumerate() {
            singular.push(u32::from(bad.is_none()));
            for b in bad.into_iter().flatten() {
                let (kind, n) = match b.data.kodaira {
                    Kodaira::I(n) => (0, n),
                    Kodaira::II => (1, 0),
                    Kodaira::III => (2, 0),
                    Kodaira::IV => (3, 0),
                    Kodaira::IStar(n) => (4, n),
                    Kodaira::IVStar => (5, 0),
                    Kodaira::IIIStar => (6, 0),
                    Kodaira::IIStar => (7, 0),
                };
                let split = b.data.split.map_or(0, |s| if s { 1 } else { 2 });
                let degree = match b.place {
                    Place::Infinite => 0,
                    Place::Finite(mut a) => {
                        a.pop();
                        let d = a.len() as u32;
                        polys.extend(narrow(a));
                        d
                    }
                };
                rows.extend([i as u32, kind, n, b.data.f, b.data.c, split, b.data.v_disc, degree]);
            }
        }
        let (n, m, s) = (rows.len() / 8, polys.len(), singular.len());
        call.give(Array::U32(rows), &[n, 8])?;
        call.give(Array::U32(polys), &[m])?;
        call.give(Array::U32(singular), &[s])
    },
};
